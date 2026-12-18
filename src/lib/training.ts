// Today's training: one short daily session built from the player's own weaknesses.
// Pure logic: which positions are due, how to mix the three sources (reviewed mistakes, opening
// habits, missed strong moves under the clock), and how the player is trending.
import type { Color } from "./types";

export type TrainSource = "blindspot" | "opening" | "clock" | "quiet";
export const SOURCES: TrainSource[] = ["blindspot", "opening", "clock", "quiet"];

/** A candidate move in a "pick a plan" position: its idea (from facts.ts) and what it gives up (Stockfish). */
export interface TrainChoice { san: string; uci: string; idea: string; winLoss: number }

export interface PuzzleState { attempts: number; solved: number; streak: number; lastSeen: number; due: number }

export interface TrainItem {
  id: string; // judge key: "m:<gameId>:<ply>" for reviewed mistakes, "op-…" opening habits, "tm-…" clock positions
  puzzleKey: string; // its key in puzzles.json
  source: TrainSource;
  fen: string;
  color: Color;
  title: string;
  context: string; // what happened in the player's games, in plain words
  cost: number; // win chance (%) given up in the game(s): biggest first among new positions
  timeLimit: number | null; // seconds, for clock positions
  timeNote?: string; // what the time limit is ("your long-think line for this time control" when absent)
  gameHref: string | null;
  puzzle: PuzzleState | null;
  choices?: TrainChoice[]; // "pick a plan" positions are multiple choice instead of a move on the board
  goodUcis: string[]; // moves Stockfish rates as good here (the best, plus any within 5%)
  // Maia: share of players at the player's level who would play one of the good moves (0..1), or null if unknown.
  learnable: number | null;
  playedUci?: string; // what the player chose in the game
  replyUci?: string; // Stockfish's best reply to the game move: what the mistake allowed
}

/**
 * Learnable-first: what a new position is worth training now. Cost (win chance given up) times how
 * often players at your level find the move (Maia). A move most of your peers find but you missed is a
 * real blindspot; one even far stronger players rarely find still counts, at 15% weight.
 */
export function learnablePriority(cost: number, learnable: number | null | undefined): number {
  if (learnable === null || learnable === undefined) return cost * 0.5; // unknown: treat as average
  return cost * (0.15 + 0.85 * Math.min(1, Math.max(0, learnable)));
}

/** Positions ready to train: misses that are due first, then new ones (learnable-first), then due reviews. */
export function dueOrder<T extends { cost: number; puzzle: PuzzleState | null; learnable?: number | null }>(items: T[], now = Date.now()): T[] {
  const missed = items.filter((m) => m.puzzle && m.puzzle.streak === 0 && m.puzzle.due <= now).sort((a, b) => a.puzzle!.due - b.puzzle!.due);
  const fresh = items.filter((m) => !m.puzzle).sort((a, b) => learnablePriority(b.cost, b.learnable) - learnablePriority(a.cost, a.learnable));
  const review = items.filter((m) => m.puzzle && m.puzzle.streak > 0 && m.puzzle.due <= now).sort((a, b) => a.puzzle!.due - b.puzzle!.due);
  return [...missed, ...fresh, ...review];
}

/**
 * The session: slots shared out by how much each source costs the player (weights), at least 2 per
 * source that has positions ready, interleaved so it never feels like three separate drills.
 */
export function buildSession(pools: Record<TrainSource, TrainItem[]>, weights: Record<TrainSource, number>, size = 12, now = Date.now()): TrainItem[] {
  const ready = Object.fromEntries(SOURCES.map((s) => [s, dueOrder(pools[s], now)])) as Record<TrainSource, TrainItem[]>;
  const live = SOURCES.filter((s) => ready[s].length && weights[s] > 0);
  if (!live.length) return [];
  const total = live.reduce((a, s) => a + weights[s], 0);
  const quota: Record<TrainSource, number> = { blindspot: 0, opening: 0, clock: 0, quiet: 0 };
  for (const s of live) quota[s] = Math.min(ready[s].length, Math.max(2, Math.round((size * weights[s]) / total)));
  // Trim the biggest quotas if the minimums overshot; top up from whatever has positions left.
  let used = live.reduce((a, s) => a + quota[s], 0);
  while (used > size) {
    const s = [...live].sort((a, b) => quota[b] - quota[a])[0];
    quota[s]--;
    used--;
  }
  for (const s of [...live].sort((a, b) => weights[b] - weights[a])) {
    const extra = Math.min(size - used, ready[s].length - quota[s]);
    if (extra > 0) { quota[s] += extra; used += extra; }
  }
  // Interleave: spread each source evenly through the session.
  const placed: { item: TrainItem; at: number }[] = [];
  for (const s of live) for (let i = 0; i < quota[s]; i++) placed.push({ item: ready[s][i], at: (i + 0.5) / quota[s] + SOURCES.indexOf(s) * 1e-3 });
  return placed.sort((a, b) => a.at - b.at).map((p) => p.item);
}

// ---- Progress ----

export interface LogEntry { t: number; source: TrainSource; id: string; solved: boolean; secs: number | null }

export interface WeekStats { week: string; n: number; solved: number; byFast: number; secs: number; timed: number }
export interface Progress {
  today: number;
  streakDays: number; // consecutive days, up to today, with at least one position trained
  weeks: WeekStats[]; // oldest first, last 8 weeks
  bySource: Record<TrainSource, { n: number; solved: number; recentRate: number | null; earlierRate: number | null }>;
}

const DAY = 86_400_000;
const dayKey = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Monday of the week, as YYYY-MM-DD. */
export function weekKey(t: number): string {
  const d = new Date(t);
  const monday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - ((d.getUTCDay() + 6) % 7) * DAY;
  return dayKey(monday);
}

export function trainingProgress(log: LogEntry[], timeLimits: Record<string, number>, now = Date.now()): Progress {
  const days = new Set(log.map((e) => dayKey(e.t)));
  let streakDays = 0;
  // A streak still counts if today hasn't been trained yet.
  for (let d = days.has(dayKey(now)) ? now : now - DAY; days.has(dayKey(d)); d -= DAY) streakDays++;

  const weeks: WeekStats[] = [];
  for (let i = 7; i >= 0; i--) weeks.push({ week: weekKey(now - i * 7 * DAY), n: 0, solved: 0, byFast: 0, secs: 0, timed: 0 });
  for (const e of log) {
    const w = weeks.find((x) => x.week === weekKey(e.t));
    if (!w) continue;
    w.n++;
    if (e.solved) w.solved++;
    if (e.secs !== null) {
      w.secs += e.secs;
      w.timed++;
      const limit = timeLimits[e.id];
      if (e.solved && limit && e.secs <= limit) w.byFast++;
    }
  }

  const rate = (xs: LogEntry[]) => (xs.length >= 3 ? Math.round((xs.filter((e) => e.solved).length / xs.length) * 100) : null);
  const bySource = {} as Progress["bySource"];
  for (const s of SOURCES) {
    const mine = log.filter((e) => e.source === s);
    bySource[s] = {
      n: mine.length,
      solved: mine.filter((e) => e.solved).length,
      recentRate: rate(mine.filter((e) => e.t > now - 14 * DAY)),
      earlierRate: rate(mine.filter((e) => e.t <= now - 14 * DAY)),
    };
  }
  return { today: log.filter((e) => dayKey(e.t) === dayKey(now)).length, streakDays, weeks, bySource };
}

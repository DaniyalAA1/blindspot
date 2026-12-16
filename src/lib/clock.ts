// The clock lab, pure part: how a player spends their time, from the clock data in their games.
// No engine here (see clockScan.ts). Everything is relative to the player's own habits per time
// control, so a "long think" means long for *them* in *that* time control.
import { positionKind, type PositionKind } from "./facts";
import { openingFamily, parseTimeControl } from "./pgn";
import type { Color, Game } from "./types";

export const CLOCK_REPORT_VERSION = 3;
const OPENING_MOVES = 10; // the player's first 10 moves count as "the opening" for clock purposes

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const timed = (g: Game) => !!g.userColor && !!parseTimeControl(g.timeControl) && g.plies.some((p) => p.timeSpent !== null);

export interface ThinkThreshold {
  timeControl: string;
  games: number;
  median: number; // the player's median seconds per move (after their first 3 moves)
  long: number; // seconds from which a move counts as a long think
}

/** Per time control: the player's typical move time and what counts as a long think for them. */
export function thinkThresholds(games: Game[]): Record<string, ThinkThreshold> {
  const by: Record<string, { times: number[]; games: number }> = {};
  for (const g of games) {
    if (!timed(g)) continue;
    const e = (by[g.timeControl] ??= { times: [], games: 0 });
    e.games++;
    for (const p of g.plies) if (p.color === g.userColor && p.ply > 6 && p.timeSpent !== null) e.times.push(p.timeSpent);
  }
  const out: Record<string, ThinkThreshold> = {};
  for (const [tc, e] of Object.entries(by)) {
    const base = parseTimeControl(tc)!.base;
    const med = median(e.times);
    out[tc] = { timeControl: tc, games: e.games, median: Math.round(med * 10) / 10, long: Math.round(Math.max(5, base * 0.04, med * 3)) };
  }
  return out;
}

export interface OpeningClock {
  family: string;
  color: Color;
  games: number;
  openingSeconds: number; // average seconds the player spends on their first 10 moves
  openingShare: number; // ...as % of their starting clock
  clockLeftAfter: number; // average % of the starting clock left after their 15th move
  timeLosses: number; // games lost on time
  timeLossRate: number; // %
}

/** Where the clock goes, per opening (only openings with at least 10 timed games). */
export function openingClocks(games: Game[]): OpeningClock[] {
  const by = new Map<string, { family: string; color: Color; n: number; secs: number; share: number; left: number[]; losses: number }>();
  for (const g of games) {
    if (!timed(g)) continue;
    const base = parseTimeControl(g.timeControl)!.base;
    if (!base) continue;
    const family = openingFamily(g.opening);
    const k = `${g.userColor}|${family}`;
    const e = by.get(k) ?? { family, color: g.userColor!, n: 0, secs: 0, share: 0, left: [], losses: 0 };
    const mine = g.plies.filter((p) => p.color === g.userColor);
    const first = mine.slice(0, OPENING_MOVES).reduce((s, p) => s + (p.timeSpent ?? 0), 0);
    e.n++;
    e.secs += first;
    e.share += (first / base) * 100;
    const at15 = mine[14]?.clockAfter;
    if (at15 !== undefined && at15 !== null) e.left.push((at15 / base) * 100);
    const me = g.userColor === "w" ? g.white : g.black;
    if (me.result === "timeout") e.losses++;
    by.set(k, e);
  }
  return [...by.values()]
    .filter((e) => e.n >= 10)
    .map((e) => ({
      family: e.family, color: e.color, games: e.n,
      openingSeconds: Math.round(e.secs / e.n),
      openingShare: Math.round(e.share / e.n),
      clockLeftAfter: e.left.length ? Math.round(e.left.reduce((a, b) => a + b, 0) / e.left.length) : 0,
      timeLosses: e.losses,
      timeLossRate: Math.round((e.losses / e.n) * 1000) / 10,
    }))
    .sort((a, b) => b.games - a.games);
}

export interface Candidate {
  gameId: string;
  ply: number;
  moveNumber: number;
  color: Color;
  fen: string; // position before the move
  san: string;
  uci: string;
  secs: number;
  long: boolean;
  kind: PositionKind;
  endTime: number;
  opponent: string;
  timeControl: string;
}

/**
 * Moves worth judging: every long think in the player's most recent timed games, plus a few
 * normal-speed moves in attacking positions from the same games, as a baseline to compare against.
 */
export function thinkCandidates(games: Game[], thresholds: Record<string, ThinkThreshold>, maxGames = 200, normalPerGame = 2): Candidate[] {
  const out: Candidate[] = [];
  const recent = games.filter(timed).sort((a, b) => b.endTime - a.endTime).slice(0, maxGames);
  for (const g of recent) {
    const t = thresholds[g.timeControl];
    if (!t) continue;
    const opp = (g.userColor === "w" ? g.black : g.white).username;
    let attackNormals = 0;
    let otherNormals = 0;
    // Skip the first 5 moves (mostly memorised).
    const mine = g.plies.filter((p) => p.color === g.userColor && p.ply > 10 && p.timeSpent !== null);
    // Baseline picks are spread through the game, deterministically, so reruns judge the same moves.
    const stride = Math.max(1, Math.floor(mine.length / (normalPerGame + 1)));
    for (const [i, p] of mine.entries()) {
      const long = p.timeSpent! >= t.long;
      const kind = positionKind(p.fenBefore);
      if (!long) {
        if (kind === "attack" && attackNormals < normalPerGame) attackNormals++;
        else if (kind !== "attack" && otherNormals < normalPerGame && i % stride === stride - 1) otherNormals++;
        else continue;
      }
      out.push({
        gameId: g.id, ply: p.ply, moveNumber: p.moveNumber, color: p.color, fen: p.fenBefore, san: p.san, uci: p.uci,
        secs: p.timeSpent!, long, kind, endTime: g.endTime, opponent: opp, timeControl: g.timeControl,
      });
    }
  }
  return out;
}

// ---- Report (filled in by clockScan.ts) ----

export interface JudgedThink extends Candidate {
  winLoss: number;
  isBest: boolean;
  bestSan: string;
  bestUci: string;
  bestLine: string[];
  onlyMove: boolean; // the best move is far better than the second best: a position that demanded precision
  // There was one clearly best move to find (10%+ better than the next) that keeps or wins the game.
  opportunity: boolean;
  bestType: "check" | "capture" | "threat" | "quiet"; // what the engine's move does
  lines: { san: string; uci: string; winLoss: number }[]; // Stockfish's top moves, win chance each gives up
  fine: number; // how many of those are within 3% of the best
}

export interface ThinkStats {
  n: number;
  good: number; // within 5% of the best move
  mistakes: number; // gave up 10% or more
  secs: number; // total seconds spent
}

export interface ClockReport {
  version: number;
  createdAt: number;
  depth: number;
  gamesScanned: number;
  thresholds: Record<string, ThinkThreshold>;
  openings: OpeningClock[];
  stats: Record<PositionKind | "opportunity", { long: ThinkStats; normal: ThinkStats }>;
  missedAttacks: JudgedThink[]; // attacking positions where the player missed a strong move, worst first
  // Of the missed strong moves: how many were a check, a capture, a threat (attacks a loose or bigger piece), or quiet.
  cct: { missed: number; check: number; capture: number; threat: number; quiet: number };
  // Month by month, positions with something to find (attack on the king, or one clear best move):
  // how often long thinks and normal-speed moves found a good move.
  monthly: { month: string; long: { n: number; good: number }; normal: { n: number; good: number } }[];
  // Quiet long thinks: how many had at least two near-equal good moves (no single move to find),
  // and the ones that went wrong, for the "pick a plan" trainer.
  quiet: { long: number; manyGood: number };
  quietMisses: JudgedThink[];
}

export function emptyStats(): ClockReport["stats"] {
  const z = (): ThinkStats => ({ n: 0, good: 0, mistakes: 0, secs: 0 });
  return { attack: { long: z(), normal: z() }, defense: { long: z(), normal: z() }, quiet: { long: z(), normal: z() }, opportunity: { long: z(), normal: z() } };
}

export function summarize(judged: JudgedThink[]): Pick<ClockReport, "stats" | "missedAttacks" | "cct" | "monthly" | "quiet" | "quietMisses"> {
  const stats = emptyStats();
  const add = (s: ThinkStats, j: JudgedThink) => {
    s.n++;
    s.secs += j.secs;
    if (j.winLoss < 5) s.good++;
    if (j.winLoss >= 10) s.mistakes++;
  };
  for (const j of judged) {
    add(stats[j.kind][j.long ? "long" : "normal"], j);
    if (j.opportunity) add(stats.opportunity[j.long ? "long" : "normal"], j);
  }
  // Positions with something to find (an attack on the king, or one clearly best move) that the player missed.
  const missedAttacks = judged.filter((j) => (j.kind === "attack" || j.opportunity) && j.winLoss >= 8).sort((a, b) => Number(b.long) - Number(a.long) || b.winLoss - a.winLoss);
  const months = new Map<string, ClockReport["monthly"][number]>();
  for (const j of judged) {
    if (j.kind !== "attack" && !j.opportunity) continue;
    const month = new Date(j.endTime * 1000).toISOString().slice(0, 7);
    const m = months.get(month) ?? { month, long: { n: 0, good: 0 }, normal: { n: 0, good: 0 } };
    const s = m[j.long ? "long" : "normal"];
    s.n++;
    if (j.winLoss < 5) s.good++;
    months.set(month, m);
  }
  const quietLong = judged.filter((j) => j.kind === "quiet" && j.long && j.lines.length >= 3);
  return {
    stats,
    quiet: { long: quietLong.length, manyGood: quietLong.filter((j) => j.fine >= 2).length },
    quietMisses: quietLong.filter((j) => j.winLoss >= 8 && !j.opportunity).sort((a, b) => b.winLoss - a.winLoss).slice(0, 60),
    monthly: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
    missedAttacks: missedAttacks.slice(0, 60),
    cct: {
      missed: missedAttacks.length,
      check: missedAttacks.filter((m) => m.bestType === "check").length,
      capture: missedAttacks.filter((m) => m.bestType === "capture").length,
      threat: missedAttacks.filter((m) => m.bestType === "threat").length,
      quiet: missedAttacks.filter((m) => m.bestType === "quiet").length,
    },
  };
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

/** Plain-language findings, written by code from the numbers (no AI). */
export function clockInsights(r: ClockReport): string[] {
  const out: string[] = [];
  const o = r.stats.opportunity;
  if (o.long.n >= 5 && o.normal.n >= 5) {
    const lg = pct(o.long.good, o.long.n), nm = pct(o.normal.good, o.normal.n);
    out.push(`When there was one clearly best move to find, your long thinks found it ${lg}% of the time (${o.long.n} positions) and your normal-speed moves ${nm}% (${o.normal.n}).` +
      (lg <= nm + 5
        ? " Part of that gap is that you think longest in the hardest positions, but the extra time clearly isn't buying you the move: a faster way to spot it beats more minutes."
        : " Your long thinks do pay off here; the aim is to get there sooner."));
  }
  const a = r.stats.attack;
  if (a.long.n >= 5 && a.normal.n >= 5) {
    const lg = pct(a.long.good, a.long.n), nm = pct(a.normal.good, a.normal.n);
    out.push(lg <= nm
      ? `In attacking positions, your long thinks find a good move ${lg}% of the time, and your normal-speed moves ${nm}%. Thinking longer isn't finding you more attacking moves: it mostly costs clock.`
      : `In attacking positions, your long thinks find a good move ${lg}% of the time, against ${nm}% for your normal-speed moves. Your long thinks do help; the aim is to reach the same move faster.`);
  }
  if (a.long.n >= 3) {
    out.push(`You made ${a.long.n} long thinks in attacking positions (${Math.round(a.long.secs / 60)} minutes in total); ${a.long.mistakes} of them ended in a mistake.`);
  }
  // Where the long-think minutes actually go.
  const kinds = (["attack", "defense", "quiet"] as const).map((k) => ({ k, ...r.stats[k].long }));
  const total = kinds.reduce((x, k) => x + k.secs, 0);
  const sink = [...kinds].sort((x, y) => y.secs - x.secs)[0];
  if (total > 600 && sink.n >= 10) {
    const name = sink.k === "quiet" ? "quiet positions, with no direct pressure on either king" : sink.k === "attack" ? "attacking positions" : "defensive positions";
    out.push(`Most of your thinking time goes into ${name}: ${Math.round(sink.secs / 60)} of ${Math.round(total / 60)} long-think minutes, ${sink.n} moves, ${sink.mistakes} of them mistakes.` +
      (sink.k === "quiet" ? " In quiet positions a sound plan beats an exact calculation: pick a plan, play the move that serves it, and save the minutes for sharp moments." : ""));
  }
  if (r.quiet.long >= 10) {
    out.push(`In ${pct(r.quiet.manyGood, r.quiet.long)}% of your quiet long thinks, Stockfish had at least two moves within 3% of each other: there was no single move to find. In those positions, choose a plan, play a move that serves it, and keep your clock.`);
  }
  const c = r.cct;
  if (c.missed >= 3) {
    const forcing = c.check + c.capture + c.threat;
    out.push(`Of the ${c.missed} strong moves you missed: ${c.check} checks, ${c.capture} captures, ${c.threat} threats and ${c.quiet} quiet moves. ` +
      (forcing / c.missed >= 0.5
        ? "Most were forcing: before any long think, list every check, capture and threat, in that order."
        : "Many were quiet moves (improving a piece, stopping a counterplay idea): after checking the forcing moves, ask what your worst piece is and what your opponent wants."));
  }
  const slow = [...r.openings].filter((o) => o.games >= 20).sort((x, y) => y.openingShare - x.openingShare)[0];
  if (slow && slow.openingShare >= 15) {
    out.push(`Your slowest opening is the ${slow.family} as ${slow.color === "w" ? "White" : "Black"}: your first 10 moves use ${slow.openingShare}% of your clock on average.`);
  }
  return out;
}

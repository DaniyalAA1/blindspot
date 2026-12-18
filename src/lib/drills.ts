// Targeted drills (pure): the player's trainable positions, grouped into decks by what they train
// (an opening they play, a tactic motif they miss, a positional idea, an endgame type, the clock), and
// ranked by return on investment: how many points the deck's mistakes cost, recent games counting more,
// discounted by how much of the deck the player has already mastered.
import { recencyWeight, HALF_LIFE, RECENT } from "./lessons";
import { dueOrder, type TrainItem } from "./training";

export type DrillCategory = "openings" | "tactics" | "defense" | "positional" | "endgame" | "clock";
export const CATEGORY_ORDER: DrillCategory[] = ["openings", "tactics", "defense", "positional", "endgame", "clock"];

export const CATEGORIES: Record<DrillCategory, { title: string; icon: string; blurb: string }> = {
  openings: { title: "Your openings", icon: "📖", blurb: "Habits and early mistakes in the openings you play most" },
  tactics: { title: "Tactics you miss", icon: "⚔", blurb: "Winning shots that were on the board, grouped by motif" },
  defense: { title: "Threats and blunders", icon: "🛡", blurb: "Pieces left loose and opponent threats you didn't see" },
  positional: { title: "Positional ideas", icon: "♟", blurb: "Plans, pawn moves and piece placement where you go wrong" },
  endgame: { title: "Endgames", icon: "🏁", blurb: "Technique in the endings you actually reach" },
  clock: { title: "Speed and the clock", icon: "⏱", blurb: "Strong moves you were too slow to find, and moves under time pressure" },
};

/** One trainable position in a deck, with when it happened (for recency weighting). */
// endTime: unix seconds. dated: false when endTime is an estimate (an opening habit across many games, a
// clock-lab position): it still weights the stake, but stays out of the "last 90 days" counts and trends.
export interface DrillCard { item: TrainItem; endTime: number; dated?: boolean }

export interface DeckInput {
  id: string; // stable: "op:w:Vienna Game", "tac:fork", ...
  category: DrillCategory;
  title: string;
  icon: string;
  blurb: string; // what it trains, one sentence
  hint: string; // what to look for, shown while drilling
  href?: string; // where to read more (lesson, opening lab, clock lab)
  cards: DrillCard[];
}

export interface DeckStats {
  positions: number;
  due: number; // ready now: missed and due, or never tried
  fresh: number; // never tried
  mastered: number; // solved twice or more in a row
  tried: number;
  solved: number; // last try solved
  points: number; // expected points lost in games (sum of win% / 100)
  stake: number; // the same, each mistake halved per half-life of age
  recent: number; // positions from the last 90 days
  recentPoints: number; // points lost in those
  earlier: number; // positions from the year before the last 90 days
  lastSeen: number; // unix seconds
  masteredShare: number; // 0..1
}

export interface Deck extends Omit<DeckInput, "cards"> {
  stats: DeckStats;
  score: number;
  dormant: boolean; // none of it in the last 90 days, though the player has played plenty: ranked lower
  preview: { fen: string; color: "w" | "b" } | null;
}

const DAY = 86_400;

export function deckStats(cards: DrillCard[], now = Date.now(), halfLife = HALF_LIFE): DeckStats {
  const nowSec = now / 1000;
  const tried = cards.filter((c) => c.item.puzzle);
  const dated = cards.filter((c) => c.dated !== false);
  const recent = dated.filter((c) => c.endTime >= nowSec - RECENT * DAY);
  const mastered = tried.filter((c) => c.item.puzzle!.streak >= 2).length;
  return {
    positions: cards.length,
    due: cards.filter((c) => !c.item.puzzle || c.item.puzzle.due <= now).length,
    fresh: cards.length - tried.length,
    mastered,
    tried: tried.length,
    solved: tried.filter((c) => c.item.puzzle!.streak > 0).length,
    points: Math.round(cards.reduce((a, c) => a + c.item.cost, 0)) / 100,
    stake: cards.reduce((a, c) => a + c.item.cost * recencyWeight(c.endTime, nowSec, halfLife), 0) / 100,
    recent: recent.length,
    recentPoints: Math.round(recent.reduce((a, c) => a + c.item.cost, 0)) / 100,
    earlier: dated.filter((c) => c.endTime < nowSec - RECENT * DAY && c.endTime >= nowSec - (RECENT + 365) * DAY).length,
    lastSeen: dated.reduce((a, c) => Math.max(a, c.endTime), 0),
    masteredShare: cards.length ? mastered / cards.length : 0,
  };
}

/**
 * ROI: points at stake (recent mistakes count more), scaled down by how much is already mastered
 * (a mastered deck still keeps 30%: the habit can come back in games), and slightly by how few
 * positions are ready now (nothing due = nothing to gain today).
 */
export function deckScore(s: DeckStats): number {
  if (!s.positions) return 0;
  const readyShare = s.due / s.positions;
  return s.stake * (1 - 0.7 * s.masteredShare) * (0.6 + 0.4 * readyShare);
}

/**
 * opts.recentGames: reviewed games in the last 90 days. With 30 or more, a deck with no positions from that
 * window is dormant (an opening the player stopped playing, a habit gone quiet) and keeps 30% of its score.
 */
export function rankDecks(inputs: DeckInput[], opts: { now?: number; halfLife?: number; minPositions?: number; recentGames?: number } = {}): Deck[] {
  const now = opts.now ?? Date.now();
  const min = opts.minPositions ?? 3;
  return inputs
    .filter((d) => d.cards.length >= min)
    .map(({ cards, ...rest }) => {
      const stats = deckStats(cards, now, opts.halfLife);
      const first = deckOrder(cards, now, opts.halfLife)[0];
      const dormant = (opts.recentGames ?? 0) >= 30 && stats.recent === 0 && cards.some((c) => c.dated !== false);
      return { ...rest, stats, dormant, score: Math.round(deckScore(stats) * (dormant ? 0.3 : 1) * 100) / 100, preview: first ? { fen: first.fen, color: first.color } : null };
    })
    .sort((a, b) => b.score - a.score);
}

/**
 * The order to drill a deck in: missed-and-due first, then new positions (recent and costly first,
 * learnable-first when Maia knows), then due reviews. Positions not due are left out.
 */
export function deckOrder(cards: DrillCard[], now = Date.now(), halfLife = HALF_LIFE): TrainItem[] {
  const nowSec = now / 1000;
  const weight = new Map(cards.map((c) => [c.item, recencyWeight(c.endTime, nowSec, halfLife)]));
  // dueOrder sorts new positions by cost (x learnability): fold recency into the cost it sees.
  const scaled = cards.map((c) => ({ ...c.item, cost: c.item.cost * weight.get(c.item)!, orig: c.item }));
  return dueOrder(scaled, now).map((s) => s.orig);
}

/**
 * A mixed session from several decks: slots shared by each deck's score (at least 2 each), each deck's
 * positions in its own drill order, interleaved so the same theme doesn't come twice in a row when avoidable.
 */
export function mixDecks(decks: { id: string; score: number; items: TrainItem[] }[], size = 12): { deck: string; item: TrainItem }[] {
  const live = decks.filter((d) => d.items.length && d.score > 0);
  if (!live.length) return [];
  const total = live.reduce((a, d) => a + d.score, 0);
  const quota = new Map(live.map((d) => [d.id, Math.min(d.items.length, Math.max(2, Math.round((size * d.score) / total)))]));
  let used = [...quota.values()].reduce((a, b) => a + b, 0);
  while (used > size) {
    const [id] = [...quota.entries()].sort((a, b) => b[1] - a[1])[0];
    quota.set(id, quota.get(id)! - 1);
    used--;
  }
  for (const d of live) {
    const extra = Math.min(size - used, d.items.length - quota.get(d.id)!);
    if (extra > 0) { quota.set(d.id, quota.get(d.id)! + extra); used += extra; }
  }
  const seen = new Set<string>();
  const placed: { deck: string; item: TrainItem; at: number }[] = [];
  live.forEach((d, k) => {
    const q = quota.get(d.id)!;
    let i = 0;
    for (const item of d.items) {
      if (i >= q) break;
      if (seen.has(item.id)) continue; // a position can sit in two decks (an opening and a motif)
      seen.add(item.id);
      placed.push({ deck: d.id, item, at: (i + 0.5) / q + k * 1e-3 });
      i++;
    }
  });
  return placed.sort((a, b) => a.at - b.at).map(({ deck, item }) => ({ deck, item }));
}

/** Endgame type from the pieces left (kings and pawns aside). */
export type EndgameKind = "pawn" | "rook" | "minor" | "queen" | "rook-minor" | "queen-plus";
export function endgameKind(fen: string): EndgameKind {
  const board = fen.split(" ")[0].toLowerCase();
  const n = (ch: string) => [...board].filter((c) => c === ch).length;
  const q = n("q"), r = n("r"), minor = n("b") + n("n");
  if (!q && !r && !minor) return "pawn";
  if (q) return r || minor ? "queen-plus" : "queen";
  if (r && minor) return "rook-minor";
  return r ? "rook" : "minor";
}

/** The top decks to mix into one session: best score first, at most one per category so the session covers different skills. */
export function topDecks<T extends { category: DrillCategory; score: number; stats: { due: number } }>(ranked: T[], n = 3): T[] {
  const out: T[] = [];
  for (const d of ranked) {
    if (out.length >= n) break;
    if (d.stats.due && !out.some((o) => o.category === d.category)) out.push(d);
  }
  return out;
}

// ---------- the weekly plan ----------
// Three focus decks a week, one per area, kept all week so the work adds up. Mon-Sat rotate through them
// (each gets two days), Sunday mixes all three. Next week the ranking is redone: a deck that was just
// drilled counts half when choosing, so another weakness gets its turn unless this one still dominates.

export interface WeekPlan { week: string; decks: string[] }
export const PER_DAY = 10;
export const WEEK_TARGET = PER_DAY * 2; // first tries per deck per week: its two days

/** A local calendar day as YYYY-MM-DD (the player's day, not UTC's). */
export function localDay(t = Date.now()): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Local midnight at the start of day `i` of the week starting on Monday `week` (YYYY-MM-DD). */
export function weekDayStart(week: string, i = 0): number {
  const [y, m, d] = week.split("-").map(Number);
  return new Date(y, m - 1, d + i).getTime();
}

/** The Monday (local, YYYY-MM-DD) of the week `now` falls in. */
export function weekOf(now = Date.now()): string {
  const d = new Date(now);
  const back = (d.getDay() + 6) % 7; // days since Monday
  return localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime());
}

/** This week's three decks: the top ROI decks in different areas, with last week's at half weight. */
export function pickWeekDecks<T extends { id: string; category: DrillCategory; score: number; stats: { due: number } }>(ranked: T[], lastWeek: string[] = [], n = 3): string[] {
  const adjusted = ranked.map((d) => ({ ...d, score: lastWeek.includes(d.id) ? d.score / 2 : d.score })).sort((a, b) => b.score - a.score);
  return topDecks(adjusted, n).map((d) => d.id);
}

/** Today's slot: a deck id (Mon-Sat, rotating) or "mix" (Sunday). */
export function dayDeck(plan: WeekPlan, now = Date.now()): string {
  const day = (new Date(now).getDay() + 6) % 7; // 0 = Monday
  if (day === 6 || !plan.decks.length) return "mix";
  return plan.decks[day % plan.decks.length];
}

/** Keep this week's plan if there is one; otherwise make one (and keep at most 12 weeks of history). */
export function nextPlans<T extends { id: string; category: DrillCategory; score: number; stats: { due: number } }>(history: WeekPlan[], ranked: T[], now = Date.now()): WeekPlan[] {
  const week = weekOf(now);
  const live = new Set(ranked.map((d) => d.id));
  const cur = history.find((p) => p.week === week);
  if (cur && cur.decks.length && cur.decks.every((id) => live.has(id))) return history;
  const last = [...history].filter((p) => p.week < week).sort((a, b) => b.week.localeCompare(a.week))[0];
  const plan = { week, decks: pickWeekDecks(ranked, last?.decks ?? []) };
  if (!plan.decks.length) return history; // nothing to drill yet: don't write a plan
  return [...history.filter((p) => p.week !== week), plan].sort((a, b) => a.week.localeCompare(b.week)).slice(-12);
}

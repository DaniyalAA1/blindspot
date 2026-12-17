// "Are you improving?", pure part: the player's reviewed games month by month (accuracy, costly
// mistakes per game, each pattern and phase per game), and now-versus-then comparisons. Every number
// comes from Stockfish's reviews; this file only counts.

export interface ProgressMoment { winLoss: number; classification: string; phase: string; tags: string[] }
export interface ProgressGame { endTime: number; timeClass: string; accuracy: number | null; moments: ProgressMoment[] }

/** Costly mistakes: 10+ points of win chance (mistakes and blunders). */
export const COSTLY = 10;
/** Pattern and phase counts use the profile's rule: skip tiny slips under 7 points. */
const counts = (m: ProgressMoment) => m.winLoss >= 7;

export interface Rates {
  games: number;
  accuracy: number | null; // mean over games that have one
  mistakes: number; // costly mistakes per game
  blunders: number; // blunders per game
  tags: Record<string, number>; // per game
  phases: Record<string, number>; // per game
}

export interface MonthPoint extends Rates { month: string } // "2026-05"

const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

export function rates(games: ProgressGame[]): Rates {
  const n = games.length;
  const acc = games.map((g) => g.accuracy).filter((a): a is number => a !== null);
  const tags: Record<string, number> = {};
  const phases: Record<string, number> = {};
  let mistakes = 0, blunders = 0;
  for (const g of games) {
    for (const m of g.moments) {
      if (m.winLoss >= COSTLY) mistakes++;
      if (m.classification === "blunder") blunders++;
      if (!counts(m)) continue;
      for (const t of m.tags) tags[t] = (tags[t] ?? 0) + 1;
      phases[m.phase] = (phases[m.phase] ?? 0) + 1;
    }
  }
  const per = (r: Record<string, number>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, n ? round(v / n) : 0]));
  return {
    games: n,
    accuracy: acc.length ? round(acc.reduce((a, b) => a + b, 0) / acc.length, 1) : null,
    mistakes: n ? round(mistakes / n) : 0,
    blunders: n ? round(blunders / n) : 0,
    tags: per(tags),
    phases: per(phases),
  };
}

const monthOf = (endTime: number) => new Date(endTime * 1000).toISOString().slice(0, 7);

/** Month by month, oldest first. Months with fewer than `minGames` reviewed games are left out (too noisy). */
export function monthly(games: ProgressGame[], minGames = 5): MonthPoint[] {
  const by = new Map<string, ProgressGame[]>();
  for (const g of games) {
    const k = monthOf(g.endTime);
    (by.get(k) ?? by.set(k, []).get(k)!).push(g);
  }
  return [...by.entries()]
    .filter(([, gs]) => gs.length >= minGames)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, gs]) => ({ month, ...rates(gs) }));
}

export interface Comparison {
  now: Rates & { from: number; to: number }; // unix seconds
  then: Rates & { from: number; to: number };
  label: string; // what "then" is: "a year ago" or "when you started"
}

const DAY = 86_400;

/**
 * The last 90 days against the same 90 days a year earlier (or, without enough games then, the
 * player's first 90 reviewed days). Null when either side has fewer than `minGames` games.
 */
export function compare(games: ProgressGame[], minGames = 15): Comparison | null {
  if (!games.length) return null;
  const sorted = [...games].sort((a, b) => a.endTime - b.endTime);
  const last = sorted[sorted.length - 1].endTime;
  const first = sorted[0].endTime;
  const within = (from: number, to: number) => sorted.filter((g) => g.endTime > from && g.endTime <= to);
  const nowFrom = last - 90 * DAY;
  const now = within(nowFrom, last);
  let thenFrom = last - 455 * DAY, thenTo = last - 365 * DAY, label = "a year ago";
  let then = within(thenFrom, thenTo);
  if (then.length < minGames) {
    thenFrom = first - 1; thenTo = Math.min(first + 90 * DAY, nowFrom); label = "when you started";
    then = within(thenFrom, thenTo);
  }
  if (now.length < minGames || then.length < minGames) return null;
  return { now: { ...rates(now), from: nowFrom, to: last }, then: { ...rates(then), from: thenFrom, to: thenTo }, label };
}

export type Trend = "better" | "worse" | "same";

/** A per-game rate where lower is better: a real change is 20%+ and at least 0.05 per game. */
export function trendOf(then: number, now: number): Trend {
  const d = now - then;
  if (Math.abs(d) < 0.05 || Math.abs(d) < 0.2 * Math.max(then, now)) return "same";
  return d < 0 ? "better" : "worse";
}

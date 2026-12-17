// Weakness -> lesson pipeline (pure). Each reviewed mistake is filed under one concept (concepts.ts);
// the concepts where the player's lost win chance is most concentrated become lessons, ranked by
// expected points at stake, with each mistake counting half as much for every half year of age: a habit
// the player fixed long ago should not outrank one they still have.
import type { ConceptKey } from "./concepts";
import { trendOf, type Trend } from "./progress";

export interface LessonMoment {
  key: string; // "<gameId>:<ply>", the puzzles.json key
  gameId: string;
  endTime: number; // unix seconds
  winLoss: number; // win% given up
  concept: ConceptKey;
  specific: boolean; // a concept fact names exactly what happened on the board (best for examples)
  solved: boolean | null; // last try in the trainer: null = never tried
  deep?: boolean; // its game was reviewed at full engine depth
}

export interface LessonTrend {
  recentRate: number; // per reviewed game, last 90 days
  earlierRate: number; // per reviewed game, in the year before that (or all earlier games)
  earlierLabel: string; // "the year before" | "before that"
  status: Trend; // better = happening less
}

export interface LessonRank {
  concept: ConceptKey;
  count: number;
  games: number; // distinct games it happened in
  points: number; // expected points lost (sum of win% / 100)
  share: number; // % of all win chance lost in reviewed mistakes
  roi: number; // ranking score: points, each halved per HALF_LIFE days of age
  recentCount: number; // mistakes in the last 90 days
  lastSeen: number; // unix seconds of the latest game it happened in
  examples: string[]; // moment keys: specific ones first, then by cost weighted for recency
  then: string | null; // one example from over a year ago, to compare with now
  practice: string[]; // all its moment keys, by cost weighted for recency
  trend: LessonTrend | null;
  mastery: { tried: number; solved: number }; // last tries in the trainer
}

const DAY = 86_400;
export const HALF_LIFE = 182; // days
export const RECENT = 90; // days

/** How much a mistake from `endTime` counts now: 1 today, 1/2 after half a year, 1/4 after a year. */
export const recencyWeight = (endTime: number, nowSec: number) => 0.5 ** (Math.max(0, nowSec - endTime) / DAY / HALF_LIFE);

export function rankLessons(
  moments: LessonMoment[],
  reviewed: { gameId: string; endTime: number }[],
  opts: { now?: number; max?: number; minCount?: number } = {},
): LessonRank[] {
  const now = (opts.now ?? Date.now()) / 1000;
  const minCount = opts.minCount ?? 3;
  const total = moments.reduce((a, m) => a + m.winLoss, 0) || 1;
  const recentFrom = now - RECENT * DAY;
  const yearFrom = recentFrom - 365 * DAY;
  const recentGames = reviewed.filter((g) => g.endTime >= recentFrom).length;
  const yearGames = reviewed.filter((g) => g.endTime >= yearFrom && g.endTime < recentFrom).length;
  // Compare with the year before when there's enough of it, otherwise with everything earlier.
  const useYear = yearGames >= 20;
  const earlierGames = useYear ? yearGames : reviewed.length - recentGames;
  const isEarlier = (t: number) => t < recentFrom && (!useYear || t >= yearFrom);

  const by = new Map<ConceptKey, LessonMoment[]>();
  for (const m of moments) (by.get(m.concept) ?? by.set(m.concept, []).get(m.concept)!).push(m);

  const out: LessonRank[] = [];
  for (const [concept, ms] of by) {
    if (ms.length < minCount) continue;
    const weighted = (m: LessonMoment) => m.winLoss * recencyWeight(m.endTime, now);
    const sorted = [...ms].sort((a, b) => weighted(b) - weighted(a));
    const lost = ms.reduce((a, m) => a + m.winLoss, 0);
    const recent = ms.filter((m) => m.endTime >= recentFrom).length;
    const earlier = ms.filter((m) => isEarlier(m.endTime)).length;
    const tried = ms.filter((m) => m.solved !== null);
    let trend: LessonTrend | null = null;
    if (recentGames >= 5 && earlierGames >= 5) {
      const recentRate = Math.round((recent / recentGames) * 100) / 100;
      const earlierRate = Math.round((earlier / earlierGames) * 100) / 100;
      trend = { recentRate, earlierRate, earlierLabel: useYear ? "the year before" : "before that", status: trendOf(earlierRate, recentRate) };
    }
    out.push({
      concept,
      count: ms.length,
      games: new Set(ms.map((m) => m.gameId)).size,
      points: Math.round((lost / 100) * 10) / 10,
      share: Math.round((lost / total) * 100),
      roi: ms.reduce((a, m) => a + weighted(m), 0) / 100,
      recentCount: recent,
      lastSeen: Math.max(...ms.map((m) => m.endTime)),
      examples: [...sorted.filter((m) => m.specific), ...sorted.filter((m) => !m.specific)].slice(0, 3).map((m) => m.key),
      practice: sorted.map((m) => m.key),
      then: thenExample(ms, now),
      trend,
      mastery: { tried: tried.length, solved: tried.filter((m) => m.solved).length },
    });
  }
  return out.sort((a, b) => b.roi - a.roi).slice(0, opts.max ?? 6);
}

/** The same mistake from over a year ago: board-specific first, then full-depth reviews, then the most costly. */
function thenExample(ms: LessonMoment[], now: number): string | null {
  const old = ms.filter((m) => m.endTime < now - 365 * DAY);
  const score = (m: LessonMoment) => (m.specific ? 2000 : 0) + (m.deep ? 1000 : 0) + m.winLoss;
  return old.length ? old.reduce((a, b) => (score(b) > score(a) ? b : a)).key : null;
}

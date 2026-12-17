// Weakness -> lesson pipeline (pure). Each reviewed mistake is filed under one concept (concepts.ts);
// the concepts where the player's lost win chance is most concentrated become lessons, ranked by
// expected points at stake with recent games counting double.
import type { ConceptKey } from "./concepts";

export interface LessonMoment {
  key: string; // "<gameId>:<ply>", the puzzles.json key
  gameId: string;
  endTime: number; // unix seconds
  winLoss: number; // win% given up
  concept: ConceptKey;
  specific: boolean; // a concept fact names exactly what happened on the board (best for examples)
  solved: boolean | null; // last try in the trainer: null = never tried
}

export interface LessonRank {
  concept: ConceptKey;
  count: number;
  games: number; // distinct games it happened in
  points: number; // expected points lost (sum of win% / 100)
  share: number; // % of all win chance lost in reviewed mistakes
  roi: number; // ranking score: points, recent games (last 90 days) count double
  examples: string[]; // moment keys: specific ones first, then the most costly
  practice: string[]; // all its moment keys, most costly first
  trend: { recentRate: number; earlierRate: number } | null; // per reviewed game, last 60 days vs before
  mastery: { tried: number; solved: number }; // last tries in the trainer
}

const DAY = 86_400;

export function rankLessons(
  moments: LessonMoment[],
  reviewed: { gameId: string; endTime: number }[],
  opts: { now?: number; max?: number; minCount?: number } = {},
): LessonRank[] {
  const now = (opts.now ?? Date.now()) / 1000;
  const minCount = opts.minCount ?? 3;
  const total = moments.reduce((a, m) => a + m.winLoss, 0) || 1;
  const recentGames = reviewed.filter((g) => g.endTime >= now - 60 * DAY).length;
  const earlierGames = reviewed.length - recentGames;

  const by = new Map<ConceptKey, LessonMoment[]>();
  for (const m of moments) (by.get(m.concept) ?? by.set(m.concept, []).get(m.concept)!).push(m);

  const out: LessonRank[] = [];
  for (const [concept, ms] of by) {
    if (ms.length < minCount) continue;
    const sorted = [...ms].sort((a, b) => b.winLoss - a.winLoss);
    const points = ms.reduce((a, m) => a + m.winLoss, 0) / 100;
    const roi = ms.reduce((a, m) => a + m.winLoss * (m.endTime >= now - 90 * DAY ? 2 : 1), 0) / 100;
    const recent = ms.filter((m) => m.endTime >= now - 60 * DAY).length;
    const tried = ms.filter((m) => m.solved !== null);
    out.push({
      concept,
      count: ms.length,
      games: new Set(ms.map((m) => m.gameId)).size,
      points: Math.round(points * 10) / 10,
      share: Math.round((ms.reduce((a, m) => a + m.winLoss, 0) / total) * 100),
      roi,
      examples: [...sorted.filter((m) => m.specific), ...sorted.filter((m) => !m.specific)].slice(0, 3).map((m) => m.key),
      practice: sorted.map((m) => m.key),
      trend: recentGames >= 3 && earlierGames >= 3
        ? { recentRate: Math.round((recent / recentGames) * 100) / 100, earlierRate: Math.round(((ms.length - recent) / earlierGames) * 100) / 100 }
        : null,
      mastery: { tried: tried.length, solved: tried.filter((m) => m.solved).length },
    });
  }
  return out.sort((a, b) => b.roi - a.roi).slice(0, opts.max ?? 6);
}

// The trainer widget's view of the player's reviewed mistakes, built on the server: counts, the top
// positions of each pattern and a random sample, instead of every position (tens of thousands once the
// whole history is reviewed). Pure.
import type { Classification } from "./types";
import { pickNextPuzzle, type PuzzleInfo } from "./ui";

export interface SummaryMoment {
  gameId: string; ply: number; san: string; moveNumber: number; color: "w" | "b"; classification: Classification;
  winLoss: number; tags: string[]; fen: string; opponent: string; puzzle: PuzzleInfo | null;
}

export const TIME_TAGS = new Set(["rushed", "overthinking", "time-trouble"]);
const SHOWN = 12;
const SAMPLE = 40;

export interface MomentSummary {
  total: number;
  fresh: number;
  due: number;
  mastered: number;
  next: SummaryMoment | null;
  sample: SummaryMoment[]; // for "Random" with no pattern picked
  groups: { tag: string; count: number; top: SummaryMoment[]; sample: SummaryMoment[] }[];
}

const lean = (m: SummaryMoment): SummaryMoment => ({
  gameId: m.gameId, ply: m.ply, san: m.san, moveNumber: m.moveNumber, color: m.color, classification: m.classification,
  winLoss: m.winLoss, tags: m.tags, fen: m.fen, opponent: m.opponent, puzzle: m.puzzle,
});

function sample<T>(xs: T[], n: number, rand: () => number): T[] {
  if (xs.length <= n) return xs;
  const out = new Set<number>();
  while (out.size < n) out.add(Math.floor(rand() * xs.length));
  return [...out].map((i) => xs[i]);
}

/** `moments` sorted most costly first (as loadMoments returns them). */
export function summarizeMoments(moments: SummaryMoment[], now: number, rand: () => number = Math.random): MomentSummary {
  const by: Record<string, SummaryMoment[]> = {};
  for (const m of moments) for (const t of m.tags) if (!TIME_TAGS.has(t)) (by[t] ??= []).push(m);
  // "Positional" is the catch-all, so concrete patterns come first.
  const groups = Object.entries(by)
    .sort((a, b) => (a[0] === "positional" ? 1 : 0) - (b[0] === "positional" ? 1 : 0) || b[1].length - a[1].length)
    .map(([tag, ms]) => ({ tag, count: ms.length, top: ms.slice(0, SHOWN).map(lean), sample: sample(ms, SAMPLE, rand).map(lean) }));
  const next = pickNextPuzzle(moments, undefined, now);
  return {
    total: moments.length,
    fresh: moments.filter((m) => !m.puzzle).length,
    due: moments.filter((m) => m.puzzle && m.puzzle.due <= now).length,
    mastered: moments.filter((m) => m.puzzle && m.puzzle.streak >= 3).length,
    next: next ? lean(next) : null,
    sample: sample(moments, SAMPLE, rand).map(lean),
    groups,
  };
}

// Whole-history review, pure part: which games to review, in what order, and how long is left.

export const BACKFILL_DEPTH = 12; // ~10x faster than a full review; finds ~85% of the same mistakes
export const MIN_PLIES = 10; // shorter games (early resignations, disconnects) teach nothing

export interface BackfillGame { id: string; endTime: number; mine: boolean; plies: number }

/** Games still to review, newest first: recent games matter most if the job is stopped early. */
export function backfillQueue(games: BackfillGame[], analyzed: Set<string>): string[] {
  return games
    .filter((g) => g.mine && g.plies >= MIN_PLIES && !analyzed.has(g.id))
    .sort((a, b) => b.endTime - a.endTime)
    .map((g) => g.id);
}

/** Seconds left, from the pace so far (positions per second) and the positions still queued. */
export function backfillEta(positionsDone: number, secondsSpent: number, positionsLeft: number): number | null {
  if (positionsDone < 200 || secondsSpent <= 0) return null; // too early to tell
  return Math.round(positionsLeft / (positionsDone / secondsSpent));
}

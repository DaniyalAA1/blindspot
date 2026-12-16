// Gathers today's training pools from everything the player has built: reviewed mistakes,
// scanned openings and the clock report (server only).
import { CLOCK_REPORT_VERSION, type ClockReport, type JudgedThink } from "./clock";
import { loadMoments } from "./moments";
import { leakId, type OpeningReport } from "./openings";
import { listOpeningReports, loadClockReport, loadPuzzles, loadTrainingLog } from "./store";
import { buildSession, trainingProgress, type LogEntry, type TrainItem, type TrainSource } from "./training";

const num = (moveNumber: number, color: "w" | "b", san: string) => `${moveNumber}${color === "w" ? "." : "..."}${san}`;
const sideName = (c: "w" | "b") => (c === "w" ? "White" : "Black");
export const clockPuzzleId = (m: Pick<JudgedThink, "gameId" | "ply">) => `tm-${m.gameId}-${m.ply}`.toLowerCase().replace(/[^a-z0-9-]/g, "");

export async function trainingPools(username: string) {
  const u = encodeURIComponent(username);
  const [moments, reports, clock, puzzles] = await Promise.all([
    loadMoments(username),
    listOpeningReports<OpeningReport>(username),
    loadClockReport<ClockReport>(username),
    loadPuzzles(username),
  ]);

  const blindspot: TrainItem[] = moments
    .filter((m) => m.winLoss >= 10)
    .map((m) => ({
      id: `m:${m.gameId}:${m.ply}`,
      puzzleKey: `${m.gameId}:${m.ply}`,
      source: "blindspot",
      fen: m.fen,
      color: m.color,
      title: `${m.phase[0].toUpperCase()}${m.phase.slice(1)} vs ${m.opponent}`,
      context: `In the game you played ${num(m.moveNumber, m.color, m.san)} and gave up ${m.winLoss}% win chance. Find the better move.`,
      cost: m.winLoss,
      timeLimit: null,
      gameHref: `/review/${u}/${m.gameId}?ply=${m.ply}`,
      puzzle: m.puzzle,
    }));

  const opening: TrainItem[] = [];
  for (const r of reports) {
    for (const l of r.leaks.filter((x) => !x.practical)) {
      const id = leakId(r.color, l.key, l.uci);
      const after = l.path.length ? `after ${num(Math.floor((l.path.length - 1) / 2) + 1, (l.path.length - 1) % 2 === 0 ? "w" : "b", l.path[l.path.length - 1].san)}` : "from the start";
      opening.push({
        id,
        puzzleKey: `${id}:0`,
        source: "opening",
        fen: l.fen,
        color: r.color,
        title: `${r.family} as ${sideName(r.color)}, ${after}`,
        context: `Your habit here is ${l.san} (${l.count} games), which gives up ${l.winLoss}% win chance. Find a better move.`,
        cost: l.winLoss * Math.min(3, Math.sqrt(l.count)),
        timeLimit: null,
        gameHref: `/openings/${u}?color=${r.color}&opening=${encodeURIComponent(r.family)}`,
        puzzle: puzzles[`${id}:0`] ?? null,
      });
    }
  }

  const fresh = clock && clock.version === CLOCK_REPORT_VERSION ? clock : null;
  const clockItems: TrainItem[] = (fresh?.missedAttacks ?? []).map((m) => {
    const id = clockPuzzleId(m);
    return {
      id,
      puzzleKey: `${id}:0`,
      source: "clock",
      fen: m.fen,
      color: m.color,
      title: `Spot it fast vs ${m.opponent}`,
      context: `In the game you thought for ${Math.round(m.secs)}s and played ${num(m.moveNumber, m.color, m.san)} (−${m.winLoss}%). There was a strong move.`,
      cost: m.winLoss,
      timeLimit: fresh!.thresholds[m.timeControl]?.long ?? 10,
      gameHref: `/review/${u}/${m.gameId}?ply=${m.ply}`,
      puzzle: puzzles[`${id}:0`] ?? null,
    };
  });

  return { blindspot, opening, clock: clockItems };
}

/** Weights: the win chance each source gave up across the player's positions (same units for all three). */
export function sourceWeights(pools: Record<TrainSource, TrainItem[]>): Record<TrainSource, number> {
  const sum = (xs: TrainItem[]) => xs.reduce((a, x) => a + x.cost, 0) / 100;
  return { blindspot: sum(pools.blindspot), opening: sum(pools.opening), clock: sum(pools.clock) };
}

export async function todaysTraining(username: string, size = 12, only: TrainSource | null = null) {
  const pools = await trainingPools(username);
  const weights = sourceWeights(pools);
  if (only) for (const s of ["blindspot", "opening", "clock"] as const) if (s !== only) weights[s] = 0;
  const items = buildSession(pools, weights, size);
  const log = await loadTrainingLog<LogEntry>(username);
  const limits = Object.fromEntries(pools.clock.map((c) => [c.id, c.timeLimit ?? 10]));
  return {
    items,
    weights,
    available: { blindspot: pools.blindspot.length, opening: pools.opening.length, clock: pools.clock.length },
    progress: trainingProgress(log, limits),
  };
}

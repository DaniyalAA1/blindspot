// Gathers today's training pools from everything the player has built: reviewed mistakes,
// scanned openings and the clock report (server only).
import { CLOCK_REPORT_VERSION, type ClockReport, type JudgedThink } from "./clock";
import { loadMoments } from "./moments";
import { moveIdea } from "./facts";
import { leakId, type OpeningReport } from "./openings";
import { siteOf } from "./players";
import { maiaAvailable, maiaPolicy, maiaRating } from "./maia";
import { getProfile } from "./profile";
import { listOpeningReports, loadClockReport, loadMaiaCache, loadPuzzles, loadTrainingLog, saveMaiaCache } from "./store";
import { buildSession, SOURCES, trainingProgress, type LogEntry, type TrainChoice, type TrainItem, type TrainSource } from "./training";

const num = (moveNumber: number, color: "w" | "b", san: string) => `${moveNumber}${color === "w" ? "." : "..."}${san}`;
const sideName = (c: "w" | "b") => (c === "w" ? "White" : "Black");
export const quietPuzzleId = (m: Pick<JudgedThink, "gameId" | "ply">) => `qp-${m.gameId}-${m.ply}`.toLowerCase().replace(/[^a-z0-9-]/g, "");

/** Candidates for a quiet position: Stockfish's top moves plus the move played in the game, in a stable shuffled order. */
export function quietChoices(m: JudgedThink): TrainChoice[] {
  const all = [...m.lines.slice(0, 3)];
  if (!all.some((l) => l.uci === m.uci)) all.push({ san: m.san, uci: m.uci, winLoss: m.winLoss });
  const hash = (s: string) => [...s].reduce((h, ch) => ((h * 31) ^ ch.charCodeAt(0)) >>> 0, m.ply);
  return all
    .map((l) => ({ ...l, idea: moveIdea(m.fen, l.uci)?.text ?? "" }))
    .sort((a, b) => hash(a.uci) - hash(b.uci));
}

/** The best move plus any of Stockfish's top lines within 5% of it. */
const goodMoves = (m: JudgedThink) => [...new Set([m.bestUci, ...(m.lines ?? []).filter((l) => l.winLoss < 5).map((l) => l.uci)])];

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
      goodUcis: m.bestUci ? [m.bestUci] : [],
      learnable: null,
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
        goodUcis: [l.bestUci],
        learnable: null,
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
      goodUcis: goodMoves(m),
      learnable: null,
    };
  });

  const quiet: TrainItem[] = (fresh?.quietMisses ?? []).map((m) => {
    const id = quietPuzzleId(m);
    return {
      id,
      puzzleKey: `${id}:0`,
      source: "quiet",
      fen: m.fen,
      color: m.color,
      title: `Pick a plan vs ${m.opponent}`,
      context: `A quiet position: no attack on either king. In the game you thought for ${Math.round(m.secs)}s. Which of these moves would you play?`,
      cost: m.winLoss,
      timeLimit: fresh!.thresholds[m.timeControl]?.long ?? 10,
      gameHref: `/review/${u}/${m.gameId}?ply=${m.ply}`,
      puzzle: puzzles[`${id}:0`] ?? null,
      choices: quietChoices(m),
      playedUci: m.uci,
      goodUcis: goodMoves(m),
      learnable: null,
    };
  });

  return { blindspot, opening, clock: clockItems, quiet };
}

/** Weights: the win chance each source gave up across the player's positions (same units for all three). */
export function sourceWeights(pools: Record<TrainSource, TrainItem[]>): Record<TrainSource, number> {
  const sum = (xs: TrainItem[]) => xs.reduce((a, x) => a + x.cost, 0) / 100;
  return { blindspot: sum(pools.blindspot), opening: sum(pools.opening), clock: sum(pools.clock), quiet: sum(pools.quiet) };
}

/**
 * Maia at the player's level: for every position, the share of players like them who would play one of
 * the good moves. Cached per model and position; skipped (learnable = null) if Maia isn't installed.
 */
export async function attachLearnability(username: string, rating: number, pools: Record<TrainSource, TrainItem[]>) {
  if (!rating || !maiaAvailable(rating)) return null;
  const model = maiaRating(rating);
  const cache = await loadMaiaCache(username);
  let added = 0;
  for (const s of SOURCES) {
    for (const item of pools[s]) {
      if (!item.goodUcis.length) continue;
      const key = `${model}|${item.fen}`;
      if (!cache[key]) {
        try {
          cache[key] = await maiaPolicy(item.fen, model);
          added++;
        } catch {
          continue;
        }
      }
      item.learnable = Math.min(1, item.goodUcis.reduce((a, u) => a + (cache[key][u] ?? 0), 0));
    }
  }
  if (added) await saveMaiaCache(username, cache);
  return model;
}

export async function todaysTraining(username: string, size = 12, only: TrainSource | null = null) {
  const pools = await trainingPools(username);
  const profile = await getProfile(username);
  const model = await attachLearnability(username, profile.lichessLevel, pools);
  const weights = sourceWeights(pools);
  if (only) for (const s of SOURCES) if (s !== only) weights[s] = 0;
  const items = buildSession(pools, weights, size);
  const log = await loadTrainingLog<LogEntry>(username);
  const limits = Object.fromEntries(pools.clock.map((c) => [c.id, c.timeLimit ?? 10]));
  return {
    items,
    weights,
    available: { blindspot: pools.blindspot.length, opening: pools.opening.length, clock: pools.clock.length, quiet: pools.quiet.length },
    progress: trainingProgress(log, limits),
    // Maia's level for this player, and how many ready positions most of their peers would solve.
    level: model ? {
      model,
      rating: profile.currentRating,
      lichess: profile.lichessLevel,
      site: siteOf(username),
      blindspots: SOURCES.flatMap((s) => pools[s]).filter((i) => (i.learnable ?? 0) >= 0.5).length,
      total: SOURCES.flatMap((s) => pools[s]).filter((i) => i.learnable !== null).length,
    } : null,
  };
}

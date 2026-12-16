// The clock lab, engine part: Stockfish judges the player's long thinks (and a baseline of
// normal-speed attacking moves), so we can tell whether the extra time found better moves.
import { Chess } from "chess.js";
import { evalWhiteWin, winPercent } from "./analyze";
import {
  CLOCK_REPORT_VERSION, openingClocks, summarize, thinkCandidates, thinkThresholds,
  type Candidate, type ClockReport, type JudgedThink,
} from "./clock";
import { POOL } from "./engine";
import { hangingPieces } from "./facts";
import { cachedEvaluator } from "./openingScan";
import { loadGames } from "./store";
import type { Color } from "./types";

export const CLOCK_DEPTH = 12;
const forMover = (w: number, c: Color) => (c === "w" ? w : 100 - w);

async function judge(c: Candidate, evaluate: Awaited<ReturnType<typeof cachedEvaluator>>["evaluate"]): Promise<JudgedThink | null> {
  // Quiet long thinks get Stockfish's top 3: the quiet trainer offers them as candidate plans.
  const before = await evaluate(c.fen, CLOCK_DEPTH, c.kind === "quiet" && c.long ? 3 : 2);
  const top = before.lines[0];
  if (!top?.uci[0]) return null;
  const wBefore = forMover(evalWhiteWin(before), c.color);
  const inLines = before.lines.find((l) => l.uci[0] === c.uci);
  let wAfter: number;
  if (inLines) wAfter = forMover(winPercent(inLines.cp, inLines.mate), c.color);
  else {
    const chess = new Chess(c.fen);
    try {
      chess.move({ from: c.uci.slice(0, 2), to: c.uci.slice(2, 4), promotion: c.uci[4] });
    } catch {
      return null;
    }
    wAfter = forMover(evalWhiteWin(await evaluate(chess.fen(), CLOCK_DEPTH, 1)), c.color);
  }
  const second = before.lines[1];
  const bestType = moveType(c.fen, top.uci[0], top.san[0]);
  const wSecond = second ? forMover(winPercent(second.cp, second.mate), c.color) : wBefore;
  const r1 = (x: number) => Math.round(Math.max(0, x) * 10) / 10;
  const lines = before.lines.filter((l) => l.uci[0]).map((l) => ({ san: l.san[0], uci: l.uci[0], winLoss: r1(wBefore - forMover(winPercent(l.cp, l.mate), c.color)) }));
  return {
    ...c,
    winLoss: r1(wBefore - wAfter),
    lines,
    fine: lines.filter((l) => l.winLoss < 3).length,
    isBest: c.uci === top.uci[0],
    bestSan: top.san[0],
    bestUci: top.uci[0],
    bestLine: top.san.slice(0, 6),
    onlyMove: wBefore - wSecond >= 15,
    opportunity: wBefore - wSecond >= 10 && wBefore >= 45,
    bestType,
  };
}

/** What kind of move the engine's best move is: the habit "checks, captures, threats" in that order. */
export function moveType(fen: string, uci: string, san: string): JudgedThink["bestType"] {
  if (/[+#]/.test(san)) return "check";
  if (san.includes("x")) return "capture";
  const chess = new Chess(fen);
  const them: Color = chess.turn() === "w" ? "b" : "w";
  const before = hangingPieces(chess, them).length;
  try {
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return "quiet";
  }
  return hangingPieces(chess, them).length > before ? "threat" : "quiet";
}

export async function scanClock(username: string, maxGames: number, onProgress?: (done: number, total: number) => void): Promise<ClockReport> {
  const games = await loadGames(username);
  const thresholds = thinkThresholds(games);
  const candidates = thinkCandidates(games, thresholds, maxGames);
  const { evaluate, flush } = await cachedEvaluator(username);
  const judged: JudgedThink[] = [];
  let done = 0;
  onProgress?.(0, candidates.length);
  for (let i = 0; i < candidates.length; i += POOL.size * 2) {
    const batch = await Promise.all(candidates.slice(i, i + POOL.size * 2).map((c) => judge(c, evaluate)));
    for (const j of batch) if (j) judged.push(j);
    done += batch.length;
    onProgress?.(done, candidates.length);
  }
  await flush();
  return {
    version: CLOCK_REPORT_VERSION,
    createdAt: Date.now(),
    depth: CLOCK_DEPTH,
    gamesScanned: new Set(candidates.map((c) => c.gameId)).size,
    thresholds,
    openings: openingClocks(games),
    ...summarize(judged),
  };
}

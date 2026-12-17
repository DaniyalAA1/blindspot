import { Chess } from "chess.js";
import { analysePosition, ENGINE_NAME } from "./engine";
import type { Classification, Color, Game, GameAnalysis, PlyAnalysis, PositionEval } from "./types";

export const DEFAULT_DEPTH = 16;

/** White's win chance (0-100) from a centipawn score, using Lichess's published curve. */
export function winPercent(cp: number | null, mate: number | null): number {
  if (mate !== null) return mate > 0 ? 100 : mate < 0 ? 0 : 50;
  const c = Math.max(-1000, Math.min(1000, cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

export function evalWhiteWin(e: PositionEval): number {
  const l = e.lines[0];
  return l ? winPercent(l.cp, l.mate) : 50;
}

/** Centipawns from white's view, with mates mapped to large numbers. */
export function evalCp(e: PositionEval): number {
  const l = e.lines[0];
  if (!l) return 0;
  if (l.mate !== null) return l.mate > 0 ? 10000 - l.mate : -10000 - l.mate;
  return l.cp ?? 0;
}

const forMover = (whiteValue: number, color: Color) => (color === "w" ? whiteValue : 100 - whiteValue);

// Thresholds on the mover's lost win-percentage points (Lichess uses 5/10/15 on this scale).
export function classify(winLoss: number, isBest: boolean, legalMoves: number): Classification {
  if (legalMoves === 1) return "forced";
  if (isBest) return "best";
  if (winLoss < 2) return "excellent";
  if (winLoss < 5) return "good";
  if (winLoss < 10) return "inaccuracy";
  if (winLoss < 15) return "mistake";
  return "blunder";
}

/** Lichess-style per-move accuracy from win% lost. */
export function moveAccuracy(winLoss: number): number {
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * winLoss) - 3.1669));
}

export async function analyzeGame(
  game: Game,
  opts: { depth?: number; background?: boolean; onProgress?: (done: number, total: number) => void } = {},
): Promise<GameAnalysis> {
  const depth = opts.depth ?? DEFAULT_DEPTH;
  const fens = [game.plies[0]?.fenBefore ?? new Chess().fen(), ...game.plies.map((p) => p.fenAfter)];
  let done = 0;
  const evals = await Promise.all(
    fens.map((fen) =>
      analysePosition(fen, depth, 3, { background: opts.background }).then((e) => {
        opts.onProgress?.(++done, fens.length);
        return e;
      }),
    ),
  );

  const plies: PlyAnalysis[] = game.plies.map((p, i) => {
    const before = evals[i];
    const after = evals[i + 1];
    const best = before.lines[0];
    const bestUci = best?.uci[0] ?? p.uci;
    const isBest = bestUci === p.uci;
    const winBefore = forMover(evalWhiteWin(before), p.color);
    // If the move IS the engine's top choice, use the root score for both sides of the
    // comparison so search noise between depths doesn't show up as a "loss".
    const winAfter = isBest ? winBefore : forMover(evalWhiteWin(after), p.color);
    const winLoss = Math.max(0, winBefore - winAfter);
    const sign = p.color === "w" ? 1 : -1;
    const cpLoss = isBest ? 0 : Math.max(0, Math.min(1000, sign * (evalCp(before) - evalCp(after))));
    const legal = new Chess(p.fenBefore).moves().length;
    return {
      ply: p.ply,
      color: p.color,
      san: p.san,
      uci: p.uci,
      evalBefore: before,
      evalAfter: after,
      winBefore,
      winAfter,
      winLoss: Math.round(winLoss * 10) / 10,
      cpLoss: Math.round(cpLoss),
      classification: classify(winLoss, isBest, legal),
      bestSan: best?.san[0] ?? p.san,
      bestUci,
      isBest,
    };
  });

  const acc = (c: Color) => {
    const xs = plies.filter((p) => p.color === c).map((p) => moveAccuracy(p.winLoss));
    return xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : 0;
  };

  const focus = game.userColor;
  const keyMoments = plies
    .filter((p) => (focus ? p.color === focus : true))
    .filter((p) => ["inaccuracy", "mistake", "blunder"].includes(p.classification))
    .sort((a, b) => b.winLoss - a.winLoss)
    .map((p) => p.ply);

  return {
    gameId: game.id,
    depth,
    engine: ENGINE_NAME,
    createdAt: Date.now(),
    plies,
    accuracy: { w: acc("w"), b: acc("b") },
    keyMoments,
    moments: [], // filled in by tagMoments() once facts are computed
  };
}

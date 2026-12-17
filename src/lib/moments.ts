// The player's reviewed mistakes, as trainable positions (server only: reads the data folder).
import { loadReviewDigests } from "./reviewIndex";
import { loadGame, loadPuzzles, type PuzzleRecord } from "./store";
import type { Color } from "./types";

export interface MomentPuzzle {
  gameId: string;
  ply: number;
  san: string;
  uci: string; // the move played
  moveNumber: number;
  color: Color;
  classification: string;
  winLoss: number;
  phase: string;
  tags: string[];
  fen: string;
  bestSan: string | null;
  bestUci: string | null;
  opening: string;
  endTime: number;
  opponent: string;
  puzzle: PuzzleRecord | null;
}

export async function loadMoments(username: string): Promise<MomentPuzzle[]> {
  const [digests, puzzles] = await Promise.all([loadReviewDigests(username), loadPuzzles(username)]);
  const out: MomentPuzzle[] = [];
  for (const [id, d] of Object.entries(digests)) {
    if (!d.moments.length) continue;
    const game = await loadGame(username, id);
    if (!game) continue;
    for (const m of d.moments) {
      const ply = game.plies[m.ply - 1];
      if (!ply) continue;
      out.push({
        gameId: game.id,
        ply: m.ply,
        san: m.san,
        uci: ply.uci,
        moveNumber: ply.moveNumber,
        color: ply.color,
        classification: m.classification,
        winLoss: Math.round(m.winLoss),
        phase: m.phase,
        tags: m.tags,
        fen: ply.fenBefore,
        bestSan: m.bestSan,
        bestUci: m.bestUci,
        opening: game.opening,
        endTime: game.endTime,
        opponent: (ply.color === "w" ? game.black : game.white).username,
        puzzle: puzzles[`${game.id}:${m.ply}`] ?? null,
      });
    }
  }
  return out.sort((a, b) => b.winLoss - a.winLoss);
}

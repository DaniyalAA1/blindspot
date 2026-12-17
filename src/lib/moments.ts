// The player's reviewed mistakes, as trainable positions (server only: reads the data folder).
import { listAnalyzedIds, loadAnalysis, loadGame, loadPuzzles, type PuzzleRecord } from "./store";
import { MISSED_PUNISH_TAG } from "./chances";
import { missedReplies } from "./profile";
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
  const ids = await listAnalyzedIds(username);
  const puzzles = await loadPuzzles(username);
  const out: MomentPuzzle[] = [];
  for (const id of ids) {
    const analysis = await loadAnalysis(username, id);
    if (!analysis?.moments?.length) continue;
    const game = await loadGame(username, analysis.gameId);
    if (!game) continue;
    const missed = missedReplies(game, analysis);
    for (const m of analysis.moments) {
      const ply = game.plies[m.ply - 1];
      const a = analysis.plies[m.ply - 1];
      if (!ply || !a) continue;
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
        tags: missed.has(m.ply) && !m.tags.includes(MISSED_PUNISH_TAG) ? [...m.tags, MISSED_PUNISH_TAG] : m.tags,
        fen: ply.fenBefore,
        bestSan: a.bestSan,
        bestUci: a.bestUci ?? null,
        opening: game.opening,
        endTime: game.endTime,
        opponent: (ply.color === "w" ? game.black : game.white).username,
        puzzle: puzzles[`${game.id}:${m.ply}`] ?? null,
      });
    }
  }
  return out.sort((a, b) => b.winLoss - a.winLoss);
}

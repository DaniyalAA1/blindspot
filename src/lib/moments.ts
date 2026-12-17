// The player's reviewed mistakes, as trainable positions (server only: reads the data folder).
import { loadReviewDigests, reviewGeneration } from "./reviewIndex";
import { loadGame, loadGames, loadPuzzles, type PuzzleRecord } from "./store";
import type { Classification, Color } from "./types";

export interface MomentPuzzle {
  gameId: string;
  ply: number;
  san: string;
  uci: string; // the move played
  moveNumber: number;
  color: Color;
  classification: Classification;
  winLoss: number;
  phase: string;
  tags: string[];
  fen: string;
  bestSan: string | null;
  bestUci: string | null;
  opening: string;
  endTime: number;
  opponent: string;
  depth: number; // Stockfish depth of its game's review
  puzzle: PuzzleRecord | null;
}

// The positions themselves only change when a review does; spaced-repetition state is looked up fresh.
type Base = Omit<MomentPuzzle, "puzzle">;
const baseCache: Map<string, { gen: number; games: unknown; list: Base[] }> =
  ((globalThis as { __blindspotMoments?: Map<string, { gen: number; games: unknown; list: Base[] }> }).__blindspotMoments ??= new Map());

async function baseMoments(username: string): Promise<Base[]> {
  const digests = await loadReviewDigests(username);
  const gen = reviewGeneration(username);
  const games = await loadGames(username); // same array until games.json changes
  const key = username.toLowerCase();
  const hit = baseCache.get(key);
  if (hit && hit.gen === gen && hit.games === games) return hit.list;
  const list: Base[] = [];
  for (const [id, d] of Object.entries(digests)) {
    if (!d.moments.length) continue;
    const game = await loadGame(username, id);
    if (!game) continue;
    for (const m of d.moments) {
      const ply = game.plies[m.ply - 1];
      if (!ply) continue;
      list.push({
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
        depth: d.depth,
      });
    }
  }
  list.sort((a, b) => b.winLoss - a.winLoss);
  baseCache.set(key, { gen, games, list });
  return list;
}

export async function loadMoments(username: string): Promise<MomentPuzzle[]> {
  const [base, puzzles] = await Promise.all([baseMoments(username), loadPuzzles(username)]);
  return base.map((m) => ({ ...m, puzzle: puzzles[`${m.gameId}:${m.ply}`] ?? null }));
}

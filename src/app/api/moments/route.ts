import type { NextRequest } from "next/server";
import { bad, cleanUsername } from "@/lib/http";
import { listAnalyzedIds, loadAnalysis, loadGame, loadPuzzles } from "@/lib/store";

// Every reviewed mistake of the player, with what the trainer needs to show it as a puzzle.
export async function GET(req: NextRequest) {
  const username = cleanUsername(req.nextUrl.searchParams.get("username"));
  if (!username) return bad("Missing username");
  const ids = await listAnalyzedIds(username);
  const puzzles = await loadPuzzles(username);
  const out = [];
  for (const id of ids) {
    const analysis = await loadAnalysis(username, id);
    if (!analysis?.moments?.length) continue;
    const game = await loadGame(username, analysis.gameId);
    if (!game) continue;
    for (const m of analysis.moments) {
      const ply = game.plies[m.ply - 1];
      const a = analysis.plies[m.ply - 1];
      if (!ply || !a) continue;
      out.push({
        gameId: game.id,
        ply: m.ply,
        san: m.san,
        moveNumber: ply.moveNumber,
        color: ply.color,
        classification: m.classification,
        winLoss: Math.round(m.winLoss),
        phase: m.phase,
        tags: m.tags,
        fen: ply.fenBefore,
        bestSan: a.bestSan,
        opening: game.opening,
        endTime: game.endTime,
        opponent: (ply.color === "w" ? game.black : game.white).username,
        puzzle: puzzles[`${game.id}:${m.ply}`] ?? null,
      });
    }
  }
  out.sort((a, b) => b.winLoss - a.winLoss);
  return Response.json(out);
}

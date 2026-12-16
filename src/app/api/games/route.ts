import type { NextRequest } from "next/server";
import { bad, cleanUsername } from "@/lib/http";
import { listAnalyzedIds, loadGames } from "@/lib/store";

export async function GET(req: NextRequest) {
  const username = cleanUsername(req.nextUrl.searchParams.get("username"));
  if (!username) return bad("Missing username");
  const games = await loadGames(username);
  const analyzed = new Set(await listAnalyzedIds(username));
  return Response.json(
    games.map((g) => ({
      id: g.id,
      url: g.url,
      endTime: g.endTime,
      timeClass: g.timeClass,
      timeControl: g.timeControl,
      white: { username: g.white.username, rating: g.white.rating },
      black: { username: g.black.username, rating: g.black.rating },
      userColor: g.userColor,
      userResult: g.userResult,
      opening: g.opening,
      moves: Math.ceil(g.plies.length / 2),
      analyzed: analyzed.has(g.id.toLowerCase().replace(/[^a-z0-9_-]/g, "")),
    })),
  );
}

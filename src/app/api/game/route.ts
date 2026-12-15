import type { NextRequest } from "next/server";
import { bad, cleanUsername } from "@/lib/http";
import { loadAnalysis, loadGame } from "@/lib/store";

export async function GET(req: NextRequest) {
  const username = cleanUsername(req.nextUrl.searchParams.get("username"));
  const id = req.nextUrl.searchParams.get("id");
  if (!username || !id) return bad("Missing username or id");
  const game = await loadGame(username, id);
  if (!game) return bad("Game not found", 404);
  return Response.json({ game, analysis: await loadAnalysis(username, id) });
}

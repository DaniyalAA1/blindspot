import type { NextRequest } from "next/server";
import { bad, cleanUsername } from "@/lib/http";
import { repertoireHits, type OpeningReport } from "@/lib/openings";
import { listOpeningReports, loadGame } from "@/lib/store";

// Where a game ran into one of the player's known opening leaks.
export async function GET(req: NextRequest) {
  const username = cleanUsername(req.nextUrl.searchParams.get("username"));
  const id = req.nextUrl.searchParams.get("id");
  if (!username || !id) return bad("Missing username or id");
  const [game, reports] = await Promise.all([loadGame(username, id), listOpeningReports<OpeningReport>(username)]);
  if (!game) return bad("Game not found", 404);
  return Response.json(repertoireHits(game, reports));
}

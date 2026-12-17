import type { NextRequest } from "next/server";
import { bad, cleanUsername } from "@/lib/http";
import { summarizeMoments } from "@/lib/momentSummary";
import { loadMoments } from "@/lib/moments";
import { pickNextPuzzle } from "@/lib/ui";

// Every reviewed mistake of the player, with what the trainer needs to show it as a puzzle; or, with
// ?view=summary or ?view=next, the small views the pages use.
export async function GET(req: NextRequest) {
  const username = cleanUsername(req.nextUrl.searchParams.get("username"));
  if (!username) return bad("Missing username");
  const moments = await loadMoments(username);
  const view = req.nextUrl.searchParams.get("view");
  // The trainer widget: counts, top positions per pattern and samples (every position is too much to send).
  if (view === "summary") return Response.json(summarizeMoments(moments, Date.now()));
  // "Next puzzle" from a review page: the next due position, skipping the one just done ("<gameId>:<ply>").
  if (view === "next") return Response.json(pickNextPuzzle(moments, req.nextUrl.searchParams.get("exclude") ?? undefined) ?? null);
  return Response.json(moments);
}

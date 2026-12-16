import type { NextRequest } from "next/server";
import { bad, cleanUsername } from "@/lib/http";
import { todaysTraining } from "@/lib/trainPools";

// Today's training session: due and new positions from the player's own weaknesses, plus progress.
export async function GET(req: NextRequest) {
  const username = cleanUsername(req.nextUrl.searchParams.get("username"));
  if (!username) return bad("Missing username");
  const size = Math.max(5, Math.min(30, Number(req.nextUrl.searchParams.get("size")) || 12));
  const only = req.nextUrl.searchParams.get("only");
  return Response.json(await todaysTraining(username, size, only === "blindspot" || only === "opening" || only === "clock" || only === "quiet" ? only : null));
}

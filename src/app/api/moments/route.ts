import type { NextRequest } from "next/server";
import { bad, cleanUsername } from "@/lib/http";
import { loadMoments } from "@/lib/moments";

// Every reviewed mistake of the player, with what the trainer needs to show it as a puzzle.
export async function GET(req: NextRequest) {
  const username = cleanUsername(req.nextUrl.searchParams.get("username"));
  if (!username) return bad("Missing username");
  return Response.json(await loadMoments(username));
}

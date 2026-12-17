import type { NextRequest } from "next/server";
import { bad, cleanUsername } from "@/lib/http";
import { drillSession, drillsOverview } from "@/lib/drillData";

// Drill decks ranked by ROI, or (with ?deck=) a session: one deck, "cat:<category>" or "top".
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const username = cleanUsername(q.get("username"));
  if (!username) return bad("Missing username");
  const deck = q.get("deck");
  if (!deck) return Response.json(await drillsOverview(username));
  if (deck.length > 120) return bad("Bad deck");
  const size = Math.max(5, Math.min(30, Number(q.get("size")) || 10));
  const session = await drillSession(username, deck, size);
  return session ? Response.json(session) : bad("Unknown deck", 404);
}

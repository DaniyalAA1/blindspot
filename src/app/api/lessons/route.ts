import type { NextRequest } from "next/server";
import { bad, cleanUsername } from "@/lib/http";
import { buildLessons } from "@/lib/lessonData";

// The player's lessons: their most costly mistake concepts, with examples from their games and a test.
export async function GET(req: NextRequest) {
  const username = cleanUsername(req.nextUrl.searchParams.get("username"));
  if (!username) return bad("Missing username");
  return Response.json(await buildLessons(username));
}

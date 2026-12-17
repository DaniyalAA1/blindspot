import { after, type NextRequest } from "next/server";
import { confirmExamples } from "@/lib/confirmExamples";
import { bad, cleanUsername } from "@/lib/http";
import { buildLessons, shallowExampleGames } from "@/lib/lessonData";

// The player's lessons: their most costly mistake concepts, with examples from their games and a test.
// Examples that only have a quick review get a full-depth re-review in the background.
export async function GET(req: NextRequest) {
  const username = cleanUsername(req.nextUrl.searchParams.get("username"));
  if (!username) return bad("Missing username");
  const payload = await buildLessons(username);
  const shallow = shallowExampleGames(payload);
  if (shallow.length) {
    after(() => confirmExamples(username, shallow));
    payload.confirming = Math.max(payload.confirming, shallow.length);
  }
  return Response.json(payload);
}

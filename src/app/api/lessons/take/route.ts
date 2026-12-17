import { CONCEPTS, type ConceptKey } from "@/lib/concepts";
import { bad, cleanUsername } from "@/lib/http";
import { coachTake, type CoachTake } from "@/lib/lessonCoach";
import { buildLessons } from "@/lib/lessonData";
import { loadLessonTakes, saveLessonTakes } from "@/lib/store";

// The free coach's take on one lesson example (cached per concept + position).
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const username = cleanUsername(body.username);
  const concept = typeof body.concept === "string" && body.concept in CONCEPTS ? (body.concept as ConceptKey) : null;
  const key = typeof body.key === "string" ? body.key : null;
  if (!username || !concept || !key) return bad("Missing username, concept or key");
  const takes = await loadLessonTakes<CoachTake>(username);
  const id = `${concept}|${key}`;
  if (takes[id] && !body.force) return Response.json({ take: takes[id] });
  // The example is rebuilt on the server: the coach only sees data our code produced.
  const lesson = (await buildLessons(username)).lessons.find((l) => l.concept === concept);
  const ex = lesson?.exampleViews.find((e) => e.key === key);
  if (!lesson || !ex) return bad("No such example", 404);
  try {
    const take = await coachTake(ex, lesson.info);
    if (!take.text.length) return Response.json({ error: "The coach's answer named moves we could not verify, so it was dropped." }, { status: 502 });
    takes[id] = take;
    await saveLessonTakes(username, takes);
    return Response.json({ take });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 503 });
  }
}

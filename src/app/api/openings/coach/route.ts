import { bad, cleanUsername } from "@/lib/http";
import { coachOpening } from "@/lib/openingCoach";
import type { OpeningReport } from "@/lib/openings";
import { loadOpeningReport, saveOpeningReport } from "@/lib/store";

// Ask the (free) AI coach to explain the plans of a scanned opening. Cached in the report.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const username = cleanUsername(body.username);
  const color = body.color === "w" || body.color === "b" ? body.color : null;
  const family = typeof body.family === "string" ? body.family : null;
  if (!username || !color || !family) return bad("Missing username, color or family");
  const report = await loadOpeningReport<OpeningReport>(username, color, family);
  if (!report?.ideas) return bad("Scan this opening first", 404);
  if (report.ideas.coach && !body.force) return Response.json({ coach: report.ideas.coach });
  try {
    report.ideas.coach = await coachOpening(report);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 503 });
  }
  await saveOpeningReport(username, color, family, report);
  return Response.json({ coach: report.ideas.coach });
}

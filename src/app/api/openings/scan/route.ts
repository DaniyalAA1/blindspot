import { bad, cleanUsername, ndjsonStream } from "@/lib/http";
import { OPENING_REPORT_VERSION, type OpeningReport } from "@/lib/openings";
import { scanOpening } from "@/lib/openingScan";
import { getProfile } from "@/lib/profile";
import { loadOpeningReport, saveOpeningReport } from "@/lib/store";

// Build (or load) the opening report for one of the player's openings, streaming engine progress.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const username = cleanUsername(body.username);
  const color = body.color === "w" || body.color === "b" ? body.color : null;
  const family = typeof body.family === "string" ? body.family : null;
  if (!username || !color || !family) return bad("Missing username, color or family");
  const profile = await getProfile(username);
  const stat = profile.openings.find((o) => o.color === color && o.name === family);
  if (!stat) return bad("You have no games in that opening", 404);
  return ndjsonStream(async (send) => {
    const cached = await loadOpeningReport<OpeningReport>(username, color, family);
    if (cached && !body.force && cached.version === OPENING_REPORT_VERSION && cached.games === stat.games) {
      return send({ type: "done", report: cached });
    }
    const report = await scanOpening(username, color, family, (done, total) => send({ type: "progress", done, total }));
    // Keep the coach's notes across rescans when the typical position did not change.
    if (cached?.ideas?.coach && report.ideas && cached.ideas.fen === report.ideas.fen) report.ideas.coach = cached.ideas.coach;
    await saveOpeningReport(username, color, family, report);
    send({ type: "done", report });
  });
}

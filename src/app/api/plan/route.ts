import type { NextRequest } from "next/server";
import { DEMO } from "@/lib/demo";
import { bad, cleanUsername } from "@/lib/http";
import { leakTrends, type OpeningReport } from "@/lib/openings";
import { buildLessons } from "@/lib/lessonData";
import { buildPlan } from "@/lib/plan";
import { getProfile } from "@/lib/profile";
import { CLOCK_REPORT_VERSION, type ClockReport } from "@/lib/clock";
import { listOpeningReports, loadClockReport, loadGames } from "@/lib/store";

// The player's ranked improvement plan.
export async function GET(req: NextRequest) {
  const username = cleanUsername(req.nextUrl.searchParams.get("username"));
  if (!username) return bad("Missing username");
  const [profile, stored, clock, games, lessons] = await Promise.all([
    getProfile(username), listOpeningReports<OpeningReport>(username), loadClockReport<ClockReport>(username), loadGames(username),
    buildLessons(username, 1).catch(() => null),
  ]);
  // Current 30-day trends (stored ones date from the last scan).
  const reports = stored.map((r) => {
    const t = leakTrends(games, r);
    return { ...r, leaks: r.leaks.map((l) => ({ ...l, trend: t.get(l.key + l.uci) })) };
  });
  const top = lessons?.lessons[0];
  const lesson = top ? { concept: top.concept, title: top.info.title, principle: top.info.principle, count: top.count, games: top.games, points: top.points, share: top.share } : null;
  const plan = buildPlan(username, profile, reports, clock?.version === CLOCK_REPORT_VERSION ? clock : null, lesson);
  // The demo can't scan anything, so it doesn't suggest it.
  return Response.json(DEMO ? plan.filter((i) => i.cta !== "Scan it") : plan);
}

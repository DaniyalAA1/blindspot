import type { NextRequest } from "next/server";
import { bad, cleanUsername } from "@/lib/http";
import type { OpeningReport } from "@/lib/openings";
import { buildPlan } from "@/lib/plan";
import { getProfile } from "@/lib/profile";
import { CLOCK_REPORT_VERSION, type ClockReport } from "@/lib/clock";
import { listOpeningReports, loadClockReport } from "@/lib/store";

// The player's ranked improvement plan.
export async function GET(req: NextRequest) {
  const username = cleanUsername(req.nextUrl.searchParams.get("username"));
  if (!username) return bad("Missing username");
  const [profile, reports, clock] = await Promise.all([getProfile(username), listOpeningReports<OpeningReport>(username), loadClockReport<ClockReport>(username)]);
  return Response.json(buildPlan(username, profile, reports, clock?.version === CLOCK_REPORT_VERSION ? clock : null));
}

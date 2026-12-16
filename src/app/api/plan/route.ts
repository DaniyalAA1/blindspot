import type { NextRequest } from "next/server";
import { bad, cleanUsername } from "@/lib/http";
import type { OpeningReport } from "@/lib/openings";
import { buildPlan } from "@/lib/plan";
import { getProfile } from "@/lib/profile";
import { listOpeningReports } from "@/lib/store";

// The player's ranked improvement plan.
export async function GET(req: NextRequest) {
  const username = cleanUsername(req.nextUrl.searchParams.get("username"));
  if (!username) return bad("Missing username");
  const [profile, reports] = await Promise.all([getProfile(username), listOpeningReports<OpeningReport>(username)]);
  return Response.json(buildPlan(username, profile, reports));
}

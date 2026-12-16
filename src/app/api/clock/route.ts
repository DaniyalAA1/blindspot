import type { NextRequest } from "next/server";
import { CLOCK_REPORT_VERSION, clockInsights, type ClockReport } from "@/lib/clock";
import { bad, cleanUsername } from "@/lib/http";
import { loadClockReport } from "@/lib/store";

// The player's clock report, if one was built, with plain-language findings.
export async function GET(req: NextRequest) {
  const username = cleanUsername(req.nextUrl.searchParams.get("username"));
  if (!username) return bad("Missing username");
  const report = await loadClockReport<ClockReport>(username);
  if (!report || report.version !== CLOCK_REPORT_VERSION) return Response.json({ report: null, insights: [] });
  return Response.json({ report, insights: clockInsights(report) });
}

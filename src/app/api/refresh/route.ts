import { demoBlocked } from "@/lib/demo";
import { after, type NextRequest } from "next/server";
import { bad, cleanUsername } from "@/lib/http";
import { refreshStatus, runRefresh } from "@/lib/refresh";

// Progress of the background refresh (reviews, clock report, scanned openings).
export async function GET(req: NextRequest) {
  const username = cleanUsername(req.nextUrl.searchParams.get("username"));
  if (!username) return bad("Missing username");
  return Response.json(await refreshStatus(username));
}

// Start a refresh by hand; it runs after this response is sent.
export async function POST(req: Request) {
  const blocked = demoBlocked();
  if (blocked) return blocked;
  const body = await req.json().catch(() => ({}));
  const username = cleanUsername(body.username);
  if (!username) return bad("Missing username");
  after(() => runRefresh(username, "manual"));
  return Response.json({ started: true });
}

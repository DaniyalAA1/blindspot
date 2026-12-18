import { DEMO, demoBlocked } from "@/lib/demo";
import { after, type NextRequest } from "next/server";
import { backfillStatus, pauseBackfill, startBackfill } from "@/lib/backfill";
import { bad, cleanUsername } from "@/lib/http";

// Progress of the whole-history review. A run cut off by a server restart picks up again here:
// it was never paused, so the player still wants it.
export async function GET(req: NextRequest) {
  const username = cleanUsername(req.nextUrl.searchParams.get("username"));
  if (!username) return bad("Missing username");
  const status = await backfillStatus(username);
  if (status.state === "interrupted" && !DEMO) {
    after(() => startBackfill(username));
    return Response.json({ ...status, state: "running" });
  }
  return Response.json(status);
}

// { username, action: "start" | "pause" }. Start also resumes; pause stops after the current game.
export async function POST(req: Request) {
  const blocked = demoBlocked();
  if (blocked) return blocked;
  const body = await req.json().catch(() => ({}));
  const username = cleanUsername(body.username);
  if (!username) return bad("Missing username");
  if (body.action === "pause") return Response.json({ paused: pauseBackfill(username) });
  if (body.action !== "start") return bad("Unknown action");
  after(() => startBackfill(username));
  return Response.json({ started: true });
}

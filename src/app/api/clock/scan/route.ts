import { demoBlocked } from "@/lib/demo";
import { clockInsights } from "@/lib/clock";
import { scanClock } from "@/lib/clockScan";
import { bad, cleanUsername, ndjsonStream } from "@/lib/http";
import { saveClockReport } from "@/lib/store";

// Judge the player's long thinks in their recent games with Stockfish, streaming progress.
export async function POST(req: Request) {
  const blocked = demoBlocked();
  if (blocked) return blocked;
  const body = await req.json().catch(() => ({}));
  const username = cleanUsername(body.username);
  if (!username) return bad("Missing username");
  const games = Math.max(20, Math.min(1000, Number(body.games) || 200));
  return ndjsonStream(async (send) => {
    const report = await scanClock(username, games, (done, total) => send({ type: "progress", done, total }));
    await saveClockReport(username, report);
    send({ type: "done", report, insights: clockInsights(report) });
  });
}

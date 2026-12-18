import { demoBlocked } from "@/lib/demo";
import { bad, cleanUsername, ndjsonStream } from "@/lib/http";
import { analyzeAndTag } from "@/lib/profile";
import { loadAnalysis, loadGame } from "@/lib/store";

// Run Stockfish over every position of a game, streaming progress.
export async function POST(req: Request) {
  const blocked = demoBlocked();
  if (blocked) return blocked;
  const body = await req.json().catch(() => ({}));
  const username = cleanUsername(body.username);
  const id = typeof body.id === "string" ? body.id : null;
  if (!username || !id) return bad("Missing username or id");
  const game = await loadGame(username, id);
  if (!game) return bad("Game not found", 404);
  return ndjsonStream(async (send) => {
    const cached = body.force ? null : await loadAnalysis(username, id);
    if (cached) return send({ type: "done", analysis: cached });
    const analysis = await analyzeAndTag(username, game, (done, total) => send({ type: "progress", done, total }));
    send({ type: "done", analysis });
  });
}

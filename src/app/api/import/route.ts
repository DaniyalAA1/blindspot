import { after } from "next/server";
import { fetchGames } from "@/lib/chesscom";
import { cleanUsername, ndjsonStream, bad } from "@/lib/http";
import { rebuildProfile } from "@/lib/profile";
import { runRefresh } from "@/lib/refresh";
import { loadGames, saveGames } from "@/lib/store";

// Import (or refresh) a player's full chess.com history.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const username = cleanUsername(body.username);
  if (!username) return bad("Enter a valid chess.com username");
  const maxMonths = Number(body.maxMonths) || undefined;
  // New games make reviews, the clock report and scanned openings stale: refresh them in the
  // background once the import response is done (only what the player already uses).
  let added = 0;
  after(async () => {
    if (added > 0) await runRefresh(username, "import");
  });
  return ndjsonStream(async (send) => {
    const existing = await loadGames(username);
    const known = new Set(existing.map((g) => g.id));
    const fresh = await fetchGames(username, {
      maxMonths,
      knownIds: known,
      onProgress: (message) => send({ type: "progress", message }),
    });
    const byId = new Map(existing.map((g) => [g.id, g]));
    for (const g of fresh) byId.set(g.id, g);
    const all = [...byId.values()];
    await saveGames(username, all);
    send({ type: "progress", message: "Building your profile…" });
    const profile = await rebuildProfile(username);
    added = all.length - existing.length;
    send({ type: "done", total: all.length, added, profile, refreshing: added > 0 });
  });
}

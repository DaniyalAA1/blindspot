import { demoBlocked } from "@/lib/demo";
import { after } from "next/server";
import { fetchGames } from "@/lib/chesscom";
import { fetchLichessGames } from "@/lib/lichess";
import { accountOf, siteOf } from "@/lib/players";
import { cleanUsername, ndjsonStream, bad } from "@/lib/http";
import { rebuildProfile } from "@/lib/profile";
import { runRefresh } from "@/lib/refresh";
import { loadGames, saveGames } from "@/lib/store";

// Import (or refresh) a player's full history from chess.com, or from Lichess for "<name>@lichess".
export async function POST(req: Request) {
  const blocked = demoBlocked();
  if (blocked) return blocked;
  const body = await req.json().catch(() => ({}));
  const username = cleanUsername(body.username);
  if (!username) return bad("Enter a valid username");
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
    const onProgress = (message: string) => send({ type: "progress", message });
    const fresh = siteOf(username) === "lichess"
      ? await fetchLichessGames(accountOf(username), {
        // Only games after the newest one stored (Lichess streams the whole history otherwise).
        since: existing.length ? Math.max(...existing.map((g) => g.endTime)) : undefined,
        max: Number(body.max) || undefined,
        onProgress,
      })
      : await fetchGames(username, { maxMonths, knownIds: known, onProgress });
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

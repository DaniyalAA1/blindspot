import { DEMO, demoBlocked } from "@/lib/demo";
import fs from "node:fs/promises";
import path from "node:path";
import { gameFromPgn } from "@/lib/pgn";
import { rebuildProfile } from "@/lib/profile";
import { loadGames, saveGames } from "@/lib/store";

// Load the bundled sample game so the app is usable without a chess.com account.
export async function POST() {
  // The demo bundles the sample game already reviewed: open it rather than re-importing it.
  const bundled = DEMO ? (await loadGames("sample_player"))[0] : null;
  if (bundled) return Response.json({ username: "sample_player", gameId: bundled.id });
  const blocked = demoBlocked();
  if (blocked) return blocked;
  const pgn = await fs.readFile(path.join(process.cwd(), "samples", "vienna-sample.pgn"), "utf8");
  const game = gameFromPgn(pgn, "sample_player");
  await saveGames("sample_player", [game]);
  await rebuildProfile("sample_player");
  return Response.json({ username: "sample_player", gameId: game.id });
}

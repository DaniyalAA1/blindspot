import fs from "node:fs/promises";
import path from "node:path";
import { gameFromPgn } from "@/lib/pgn";
import { rebuildProfile } from "@/lib/profile";
import { saveGames } from "@/lib/store";

// Load the bundled sample game so the app is usable without a chess.com account.
export async function POST() {
  const pgn = await fs.readFile(path.join(process.cwd(), "samples", "vienna-sample.pgn"), "utf8");
  const game = gameFromPgn(pgn, "sample_player");
  await saveGames("sample_player", [game]);
  await rebuildProfile("sample_player");
  return Response.json({ username: "sample_player", gameId: game.id });
}

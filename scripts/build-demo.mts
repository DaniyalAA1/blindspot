// Builds demo-data/ for the public demo (BLINDSPOT_DEMO=1) from a well-known player's public chess.com games.
//   BLINDSPOT_DATA_DIR=demo-data npx tsx scripts/build-demo.mts [player] [games] [reviews]
// Opponents are anonymised: their names, game links and chess.com game ids are removed. Resumable: games
// already reviewed are skipped, so it can be stopped and run again.
import { fetchGames } from "../src/lib/chesscom";
import { MIN_PLIES } from "../src/lib/backfillPlan";
import { scanClock } from "../src/lib/clockScan";
import { scanOpening } from "../src/lib/openingScan";
import { analyzeAndTag, rebuildProfile } from "../src/lib/profile";
import { listAnalyzedIds, loadGames, loadOpeningReport, saveClockReport, saveGames, saveOpeningReport } from "../src/lib/store";
import type { Game } from "../src/lib/types";

if (!process.env.BLINDSPOT_DATA_DIR) throw new Error("Set BLINDSPOT_DATA_DIR=demo-data so your own data/ is never touched");
const player = (process.argv[2] ?? "hikaru").toLowerCase();
const MAX_GAMES = Number(process.argv[3] ?? 500);
const REVIEWS = Number(process.argv[4] ?? 150);
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

function anonymise(g: Game, n: number): Game {
  const opp = g.userColor === "w" ? "black" : "white";
  const me = g.userColor === "w" ? "white" : "black";
  const oppName = g[opp].username;
  const pgn = g.pgn
    .replace(/^\[(Link|Tournament|Match) "[^"]*"\]\r?\n/gm, "")
    .replace(/^\[Termination "(\S+)/m, (m, who) => (who === g[me].username || who === "Game" ? m : `[Termination "opponent`))
    .replace(new RegExp(`^\\[(White|Black) "${oppName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"\\]`, "gim"), (_m, side) => `[${side} "opponent"]`);
  return { ...g, id: `demo-${n}`, url: "", pgn, [opp]: { ...g[opp], username: "opponent" } };
}

// 1. Games: newest first, standard chess the player took part in, long enough to review.
let games = await loadGames(player);
if (games.length === 0) {
  log(`fetching ${player}'s recent games from chess.com`);
  const fetched = (await fetchGames(player, { maxMonths: 3, onProgress: (m) => log(m) }))
    .filter((g) => g.userColor && g.plies.length >= MIN_PLIES)
    .sort((a, b) => b.endTime - a.endTime)
    .slice(0, MAX_GAMES);
  games = fetched.map((g, i) => anonymise(g, fetched.length - i));
  await saveGames(player, games);
  log(`saved ${games.length} games`);
}

// 2. Full reviews of the newest games (depth 16, as in the app).
const done = new Set(await listAnalyzedIds(player));
const todo = games.slice(0, REVIEWS).filter((g) => !done.has(g.id));
log(`reviewing ${todo.length} games (${done.size} already done)`);
for (const [i, g] of todo.entries()) {
  const t = Date.now();
  await analyzeAndTag(player, g, undefined, { rebuild: false });
  log(`reviewed ${i + 1}/${todo.length} ${g.id} in ${((Date.now() - t) / 1000).toFixed(0)}s`);
  if ((i + 1) % 25 === 0) await rebuildProfile(player);
}
const profile = await rebuildProfile(player);

// 3. Opening lab: the same favourites the lab offers (top 5 per colour with 5+ games).
const favs = (["w", "b"] as const).flatMap((c) => profile.openings.filter((o) => o.color === c && o.games >= 5).slice(0, 5));
for (const o of favs) {
  const cached = await loadOpeningReport<{ games: number }>(player, o.color, o.name);
  if (cached?.games === o.games) continue;
  log(`opening scan: ${o.name} as ${o.color}`);
  await saveOpeningReport(player, o.color, o.name, await scanOpening(player, o.color, o.name));
}

// 4. Clock lab.
log("clock scan");
await saveClockReport(player, await scanClock(player, 200));
log("done");
process.exit(0);

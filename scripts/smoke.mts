import fs from "node:fs";
import { gameFromPgn } from "../src/lib/pgn";
import { analyzeGame } from "../src/lib/analyze";
import { moveFacts } from "../src/lib/facts";
import { parseTimeControl } from "../src/lib/pgn";

const pgn = fs.readFileSync(process.argv[2] ?? "samples/vienna-sample.pgn", "utf8");
const game = gameFromPgn(pgn, "sample_player");
console.log(game.opening, game.userColor, game.userResult, game.plies.length, "plies");
console.log(game.plies.slice(0, 4).map((p) => [p.san, p.clockAfter, p.timeSpent]));
const t0 = Date.now();
const a = await analyzeGame(game, { depth: 14 });
console.log("analysis ms", Date.now() - t0, "accuracy", a.accuracy);
for (const p of a.plies) console.log(p.ply, p.color, p.san.padEnd(6), p.classification.padEnd(10), "best", p.bestSan.padEnd(6), "loss", p.winLoss, "cp", p.cpLoss);
const base = parseTimeControl(game.timeControl)?.base ?? null;
for (const ply of a.keyMoments.slice(0, 2)) {
  const f = moveFacts(game.plies[ply - 1], a.plies[ply - 1], game.plies[ply], base);
  console.log(JSON.stringify({ ply, tags: f.tags, played: f.played, lines: f.lines.map((l) => ({ label: l.label, san: l.sanLine, swing: l.materialSwing, cp: l.evalCp, notes: l.notes })) }, null, 1));
}
process.exit(0);

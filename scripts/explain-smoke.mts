import fs from "node:fs";
import { gameFromPgn, parseTimeControl } from "../src/lib/pgn";
import { analyzeGame } from "../src/lib/analyze";
import { moveFacts } from "../src/lib/facts";
import { explain } from "../src/lib/explain";

const game = gameFromPgn(fs.readFileSync("samples/vienna-sample.pgn", "utf8"), "sample_player");
const a = await analyzeGame(game, { depth: 12 });
const ply = a.keyMoments.find((p) => p === 27) ?? a.keyMoments[0];
const f = moveFacts(game.plies[ply - 1], a.plies[ply - 1], game.plies[ply], parseTimeControl(game.timeControl)?.base ?? null);
const r = await explain(game, a.plies[ply - 1], f, null, { useAI: true });
console.log("aiError:", r.aiError);
console.log(JSON.stringify(r.explanation, null, 1));
process.exit(0);

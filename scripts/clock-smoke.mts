// Judge a player's long thinks and print the clock findings.
// Usage: npx tsx scripts/clock-smoke.mts <username> [games]
import { clockInsights } from "../src/lib/clock";
import { scanClock } from "../src/lib/clockScan";

const [username = "sample_player", n = "100"] = process.argv.slice(2);
const t = Date.now();
const r = await scanClock(username, Number(n), (d, total) => process.stdout.write(`\r${d}/${total}`));
console.log(`\n${r.gamesScanned} games in ${((Date.now() - t) / 1000).toFixed(0)}s`);
for (const [k, v] of Object.entries(r.stats)) console.log(k.padEnd(12), "long", v.long, "normal", v.normal);
console.log("cct", r.cct);
console.log(clockInsights(r).join("\n"));
for (const m of r.missedAttacks.slice(0, 5)) console.log(` ${m.gameId} ${m.moveNumber}${m.color === "w" ? "." : "..."}${m.san} (${m.secs}s, -${m.winLoss}%) best ${m.bestSan} ${m.kind}${m.opportunity ? " opp" : ""}`);
process.exit(0);

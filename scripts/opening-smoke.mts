// Scan one opening for a player and print the headline findings.
// Usage: npx tsx scripts/opening-smoke.mts <username> <w|b> "<Opening family>"
import { scanOpening } from "../src/lib/openingScan";

const [username = "sample_player", color = "w", family = "Vienna Game"] = process.argv.slice(2);
const t = Date.now();
const r = await scanOpening(username, color as "w" | "b", family, (d, n) => process.stdout.write(`\r${d}/${n}`));
console.log(`\n${r.family} as ${r.color}: ${r.games} games, score ${r.score}%, ${Object.keys(r.nodes).length} positions judged in ${((Date.now() - t) / 1000).toFixed(1)}s`);
console.log("Main line:", r.mainLine.map((m) => `${m.san}${m.verdict && m.verdict.winLoss >= 5 ? "?" : ""}(${m.count})`).join(" "));
console.log("\nLeaks:");
for (const l of r.leaks.slice(0, 6)) console.log(`  ${l.practical ? "(playable) " : ""}after ${l.path.map((p) => p.san).join(" ")}: you play ${l.san} x${l.count} (${l.share}%), -${l.winLoss}% -> best ${l.bestSan}; score after ${l.scoreAfter}%`);
console.log("\nTrouble replies:");
for (const x of r.trouble.slice(0, 5)) console.log(`  ${x.path.map((p) => p.san).join(" ")}: ${x.count} games, you score ${x.score}% vs ${x.baseline}%; you answer ${x.usual?.san ?? "?"} (-${x.usual?.winLoss ?? "?"}), best ${x.bestSan}${x.nextSlip ? `; slips later: ${x.nextSlip.path.map((p) => p.san).join(" ")} ${x.nextSlip.san} (-${x.nextSlip.winLoss}) best ${x.nextSlip.bestSan}` : ""}`);
console.log("\nStrengths:", r.strengths.map((s) => `${s.san} x${s.count}`).join(", "));
console.log("\nIdeas:", JSON.stringify({ ...r.ideas, path: r.ideas?.path.map((p) => p.san).join(" ") }, null, 0));
process.exit(0);

import type { NextRequest } from "next/server";
import { bad, cleanUsername } from "@/lib/http";
import { compare, monthly, rates, trendOf, type ProgressGame, type Rates } from "@/lib/progress";
import { loadReviewDigests } from "@/lib/reviewIndex";
import { loadGames } from "@/lib/store";

// "Are you improving?": the player's reviewed games month by month, optionally for one time control.
export async function GET(req: NextRequest) {
  const username = cleanUsername(req.nextUrl.searchParams.get("username"));
  if (!username) return bad("Missing username");
  const tc = req.nextUrl.searchParams.get("tc") || "";
  const [digests, games] = await Promise.all([loadReviewDigests(username), loadGames(username)]);

  const all: ProgressGame[] = [];
  const classes: Record<string, number> = {};
  for (const g of games) {
    const d = digests[g.id];
    if (!d || !g.userColor) continue;
    classes[g.timeClass] = (classes[g.timeClass] ?? 0) + 1;
    all.push({ endTime: g.endTime, timeClass: g.timeClass, accuracy: d.accuracy, moments: d.moments });
  }
  const picked = tc ? all.filter((g) => g.timeClass === tc) : all;
  const months = monthly(picked);
  const comparison = compare(picked);
  // "When you started" only if the reviews reach back to the player's first games; while the history
  // review is still running they don't.
  const firstGame = Math.min(...games.filter((g) => !tc || g.timeClass === tc).map((g) => g.endTime));
  if (comparison?.label === "when you started" && comparison.then.from > firstGame + 30 * 86_400) comparison.label = "your earliest reviewed games";
  const overall = rates(picked);

  // The patterns that cost the most overall, each with its line and its now-vs-then change.
  const top = Object.entries(overall.tags).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k]) => k);
  const series = (pick: (m: Rates) => Record<string, number>, keys: string[]) => keys.map((key) => {
    const then = comparison ? pick(comparison.then)[key] ?? 0 : null;
    const now = comparison ? pick(comparison.now)[key] ?? 0 : null;
    return {
      key, overall: pick(overall)[key] ?? 0,
      then, now, trend: then !== null && now !== null ? trendOf(then, now) : null,
      points: months.map((m) => pick(m)[key] ?? 0),
    };
  });

  return Response.json({
    timeClasses: Object.entries(classes).sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ key: k, games: n })),
    reviewed: picked.length,
    months,
    comparison,
    patterns: series((m) => m.tags, top),
    phases: series((m) => m.phases, ["opening", "middlegame", "endgame"]),
  });
}

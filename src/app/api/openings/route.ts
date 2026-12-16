import type { NextRequest } from "next/server";
import { bad, cleanUsername } from "@/lib/http";
import type { OpeningReport } from "@/lib/openings";
import { getProfile } from "@/lib/profile";
import { listOpeningReports } from "@/lib/store";

// The player's favourite openings (most played, per colour), with the state of each scan.
export async function GET(req: NextRequest) {
  const username = cleanUsername(req.nextUrl.searchParams.get("username"));
  if (!username) return bad("Missing username");
  const profile = await getProfile(username);
  const reports = await listOpeningReports<OpeningReport>(username);
  const pick = (c: "w" | "b") => profile.openings.filter((o) => o.color === c && o.games >= 5).slice(0, 5);
  const out = [...pick("w"), ...pick("b")].map((o) => {
    const r = reports.find((x) => x.color === o.color && x.family === o.name);
    return {
      family: o.name, color: o.color, games: o.games, wins: o.wins, draws: o.draws, losses: o.losses,
      scanned: r ? { createdAt: r.createdAt, stale: r.games !== o.games, leaks: r.leaks.filter((l) => !l.practical).length, topLeak: r.leaks[0] ?? null } : null,
    };
  });
  return Response.json({ openings: out, totalGames: profile.games });
}

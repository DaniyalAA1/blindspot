// Everything Blindspot knows about a player, rebuilt from stored games + reviews.
import { analyzeGame } from "./analyze";
import { moveFacts } from "./facts";
import { parseTimeControl } from "./pgn";
import { listAnalyzedIds, loadAnalysis, loadGames, saveAnalysis, saveProfile } from "./store";
import type { Game, GameAnalysis, OpeningStat, PlayerProfile } from "./types";

/** Analyze a game and attach the pattern tags for the player's mistakes. */
export async function analyzeAndTag(
  username: string,
  game: Game,
  onProgress?: (done: number, total: number) => void,
): Promise<GameAnalysis> {
  const analysis = await analyzeGame(game, { onProgress });
  analysis.moments = tagMoments(game, analysis);
  await saveAnalysis(username, analysis);
  await rebuildProfile(username);
  return analysis;
}

export function tagMoments(game: Game, analysis: Omit<GameAnalysis, "moments">): GameAnalysis["moments"] {
  const base = parseTimeControl(game.timeControl)?.base ?? null;
  return analysis.keyMoments.map((ply) => {
    const f = moveFacts(game.plies[ply - 1], analysis.plies[ply - 1], game.plies[ply], base);
    const a = analysis.plies[ply - 1];
    return { ply, san: a.san, classification: a.classification, phase: f.phase, winLoss: a.winLoss, tags: f.tags };
  });
}

function endReason(game: Game): string | null {
  if (!game.userColor) return null;
  const me = game.userColor === "w" ? game.white : game.black;
  const opp = game.userColor === "w" ? game.black : game.white;
  if (me.result === "win") return `won by ${opp.result}`;
  if (opp.result === "win") return `lost by ${me.result}`;
  return `drew by ${me.result}`;
}

function phaseOfPly(ply: number): string {
  return ply <= 20 ? "opening" : ply <= 60 ? "middlegame" : "endgame";
}

export async function rebuildProfile(username: string): Promise<PlayerProfile> {
  const games = (await loadGames(username)).filter((g) => g.userColor);
  const results = { win: 0, draw: 0, loss: 0 };
  const byTimeClass: PlayerProfile["byTimeClass"] = {};
  const openings = new Map<string, OpeningStat>();
  const howGamesEnd: Record<string, number> = {};
  const timeByPhase: Record<string, { total: number; n: number }> = {};
  let timeTroubleGames = 0;
  let timedGames = 0;
  let lossesOnTime = 0;

  for (const g of games) {
    const r = g.userResult ?? "draw";
    results[r]++;
    const me = g.userColor === "w" ? g.white : g.black;
    const tc = (byTimeClass[g.timeClass] ??= { games: 0, wins: 0, draws: 0, losses: 0, avgRating: 0 });
    tc.avgRating = (tc.avgRating * tc.games + me.rating) / (tc.games + 1);
    tc.games++;
    tc[r === "win" ? "wins" : r === "loss" ? "losses" : "draws"]++;

    const key = `${g.userColor}|${g.opening}`;
    const o = openings.get(key) ?? { name: g.opening, color: g.userColor!, games: 0, wins: 0, draws: 0, losses: 0 };
    o.games++;
    o[r === "win" ? "wins" : r === "loss" ? "losses" : "draws"]++;
    openings.set(key, o);

    const reason = endReason(g);
    if (reason) howGamesEnd[reason] = (howGamesEnd[reason] ?? 0) + 1;
    if (me.result === "timeout") lossesOnTime++;

    const t = parseTimeControl(g.timeControl);
    const mine = g.plies.filter((p) => p.color === g.userColor);
    if (t && mine.some((p) => p.clockAfter !== null)) {
      timedGames++;
      if (mine.some((p) => p.clockAfter !== null && p.clockAfter < t.base * 0.1)) timeTroubleGames++;
      for (const p of mine) {
        if (p.timeSpent === null) continue;
        const ph = (timeByPhase[phaseOfPly(p.ply)] ??= { total: 0, n: 0 });
        ph.total += p.timeSpent;
        ph.n++;
      }
    }
  }

  const mistakeTags: Record<string, number> = {};
  const mistakesByPhase: Record<string, number> = {};
  const ids = await listAnalyzedIds(username);
  for (const id of ids) {
    const a = await loadAnalysis(username, id);
    for (const m of a?.moments ?? []) {
      if (m.classification === "inaccuracy" && m.winLoss < 7) continue; // ignore tiny slips
      for (const t of m.tags) mistakeTags[t] = (mistakeTags[t] ?? 0) + 1;
      mistakesByPhase[m.phase] = (mistakesByPhase[m.phase] ?? 0) + 1;
    }
  }

  const profile: PlayerProfile = {
    username,
    updatedAt: Date.now(),
    games: games.length,
    byTimeClass,
    openings: [...openings.values()].sort((a, b) => b.games - a.games),
    results,
    howGamesEnd,
    time: {
      avgSecondsPerMove: Object.fromEntries(
        Object.entries(timeByPhase).map(([k, v]) => [k, Math.round((v.total / Math.max(1, v.n)) * 10) / 10]),
      ),
      timeTroubleRate: timedGames ? Math.round((timeTroubleGames / timedGames) * 100) / 100 : 0,
      lossesOnTime,
    },
    reviewedGames: ids.length,
    mistakeTags,
    mistakesByPhase,
  };
  await saveProfile(username, profile);
  return profile;
}

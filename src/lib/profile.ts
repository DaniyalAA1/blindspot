// Everything Blindspot knows about a player, rebuilt from stored games + reviews.
import { analyzeGame } from "./analyze";
import { addChanceStats, emptyChanceStats, findChances, MISSED_PUNISH_TAG } from "./chances";
import { moveFacts } from "./facts";
import { openingFamily, parseTimeControl } from "./pgn";
import { lichessLevel } from "./ratingScale";
import { loadReviewDigests } from "./reviewIndex";
import { loadGames, loadProfile, saveAnalysis, saveProfile } from "./store";
import type { Game, GameAnalysis, OpeningStat, PlayerProfile } from "./types";

export const PROFILE_VERSION = 5;

/** Load the stored profile, rebuilding it if it was saved by an older version of the app. */
export async function getProfile(username: string): Promise<PlayerProfile> {
  const p = await loadProfile(username);
  return p && p.version === PROFILE_VERSION ? p : rebuildProfile(username);
}

/** Analyze a game and attach the pattern tags for the player's mistakes. */
export async function analyzeAndTag(
  username: string,
  game: Game,
  onProgress?: (done: number, total: number) => void,
  opts: { depth?: number; rebuild?: boolean; background?: boolean } = {},
): Promise<GameAnalysis> {
  const analysis = await analyzeGame(game, { onProgress, depth: opts.depth, background: opts.background });
  analysis.moments = tagMoments(game, analysis);
  await saveAnalysis(username, analysis);
  if (opts.rebuild !== false) await rebuildProfile(username);
  return analysis;
}

export function tagMoments(game: Game, analysis: Omit<GameAnalysis, "moments">): GameAnalysis["moments"] {
  const base = parseTimeControl(game.timeControl)?.base ?? null;
  const missed = missedReplies(game, analysis);
  return analysis.keyMoments.map((ply) => {
    const f = moveFacts(game.plies[ply - 1], analysis.plies[ply - 1], game.plies[ply], base);
    const a = analysis.plies[ply - 1];
    const tags = missed.has(ply) ? [...f.tags, MISSED_PUNISH_TAG] : f.tags;
    return { ply, san: a.san, classification: a.classification, phase: f.phase, winLoss: a.winLoss, tags };
  });
}

/** The player's moves that let an opponent mistake go unpunished. */
export function missedReplies(game: Pick<Game, "userColor">, analysis: Pick<GameAnalysis, "plies">): Set<number> {
  return new Set(findChances(analysis.plies, game.userColor).filter((c) => !c.punished).map((c) => c.replyPly));
}

const HOW: Record<string, string> = {
  resigned: "resignation",
  checkmated: "checkmate",
  timeout: "time",
  abandoned: "abandonment",
  agreed: "agreement",
  repetition: "repetition",
  stalemate: "stalemate",
  insufficient: "insufficient material",
  timevsinsufficient: "timeout vs insufficient material",
  "50move": "50-move rule",
};

function endReason(game: Game): string | null {
  if (!game.userColor) return null;
  const me = game.userColor === "w" ? game.white : game.black;
  const opp = game.userColor === "w" ? game.black : game.white;
  if (me.result === "win") return `Won by ${HOW[opp.result] ?? opp.result}`;
  if (opp.result === "win") return `Lost by ${HOW[me.result] ?? me.result}`;
  return `Drew by ${HOW[me.result] ?? me.result}`;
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

    const family = openingFamily(g.opening);
    if (family !== "Unknown opening") { // no ECO data: don't list it as an opening the player chooses
      const key = `${g.userColor}|${family}`;
      const o = openings.get(key) ?? { name: family, variations: {}, color: g.userColor!, games: 0, wins: 0, draws: 0, losses: 0 };
      o.games++;
      o.variations[g.opening] = (o.variations[g.opening] ?? 0) + 1;
      o[r === "win" ? "wins" : r === "loss" ? "losses" : "draws"]++;
      openings.set(key, o);
    }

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
  const chances = emptyChanceStats();
  // The review index has every review's moments (missed-punish tag included) and chances.
  const digests = await loadReviewDigests(username);
  const ids = Object.keys(digests);
  for (const d of Object.values(digests)) {
    addChanceStats(chances, d.chances);
    for (const m of d.moments) {
      if (m.classification === "inaccuracy" && m.winLoss < 7) continue; // ignore tiny slips
      for (const t of m.tags) mistakeTags[t] = (mistakeTags[t] ?? 0) + 1;
      mistakesByPhase[m.phase] = (mistakesByPhase[m.phase] ?? 0) + 1;
    }
  }

  // The player's level now: median rating over their 100 most recent games (any time class).
  const recentRatings = [...games].sort((a, b) => b.endTime - a.endTime).slice(0, 100)
    .map((g) => (g.userColor === "w" ? g.white : g.black).rating).filter((r) => r > 0).sort((a, b) => a - b);
  const currentRating = recentRatings.length ? recentRatings[Math.floor(recentRatings.length / 2)] : 0;

  const profile: PlayerProfile = {
    version: PROFILE_VERSION,
    username,
    updatedAt: Date.now(),
    games: games.length,
    currentRating,
    lichessLevel: lichessLevel(username, games.map((g) => ({
      endTime: g.endTime, timeClass: g.timeClass, rating: (g.userColor === "w" ? g.white : g.black).rating,
    }))),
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
    chances,
  };
  // Don't create a data folder for a name with nothing in it (a typo, or a player not imported yet).
  if (games.length || ids.length) await saveProfile(username, profile);
  return profile;
}

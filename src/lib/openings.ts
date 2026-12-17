// The opening lab, pure part: a player's repertoire as a tree built from their own games.
// No engine here (see openingScan.ts), so all of this is cheap and testable.
//
// Positions are keyed by board + side to move + castling rights, so move-order transpositions
// land on the same node. Every count and score is from the player's own games and point of view.
import { openingFamily } from "./pgn";
import type { Color, Game } from "./types";

export const REP_MAX_PLY = 24; // look at the first 12 moves of each side

export interface RepMove {
  san: string;
  uci: string;
  count: number;
  w: number; // results from the player's point of view
  d: number;
  l: number;
  child: string; // key of the resulting position
  recent: string[]; // ids of the most recent games with this move (newest first, max 3)
}

export interface RepNode {
  key: string;
  fen: string;
  ply: number; // plies from the start (shortest seen)
  toMove: Color;
  count: number;
  w: number;
  d: number;
  l: number;
  moves: RepMove[]; // most played first
}

export interface Repertoire {
  color: Color; // the player's side
  family: string;
  games: number;
  w: number;
  d: number;
  l: number;
  root: string;
  nodes: Record<string, RepNode>;
}

/** Board, side to move and castling rights: ignores en passant and move counters so transpositions merge. */
export function positionKey(fen: string): string {
  return fen.split(" ").slice(0, 3).join(" ");
}

/** The player's score in percent (win = 1, draw = 0.5). */
export function scorePct(r: { w: number; d: number; l: number }): number {
  const n = r.w + r.d + r.l;
  return n ? Math.round(((r.w + r.d / 2) / n) * 1000) / 10 : 0;
}

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq";

export function gamesInOpening(games: Game[], color: Color, family: string): Game[] {
  return games.filter((g) =>
    g.userColor === color && g.plies.length > 0 && positionKey(g.plies[0].fenBefore) === START && openingFamily(g.opening) === family);
}

export function buildRepertoire(games: Game[], color: Color, family: string, maxPly = REP_MAX_PLY): Repertoire {
  const nodes: Record<string, RepNode> = {};
  const total = { w: 0, d: 0, l: 0 };
  let root = "";
  const mine = gamesInOpening(games, color, family);
  for (const g of mine) {
    const r = g.userResult === "win" ? "w" : g.userResult === "loss" ? "l" : "d";
    total[r]++;
    for (const p of g.plies.slice(0, maxPly)) {
      const key = positionKey(p.fenBefore);
      if (p.ply === 1) root = key;
      const node = (nodes[key] ??= { key, fen: p.fenBefore, ply: p.ply - 1, toMove: p.color, count: 0, w: 0, d: 0, l: 0, moves: [] });
      node.ply = Math.min(node.ply, p.ply - 1);
      node.count++;
      node[r]++;
      let mv = node.moves.find((m) => m.uci === p.uci);
      if (!mv) node.moves.push((mv = { san: p.san, uci: p.uci, count: 0, w: 0, d: 0, l: 0, child: positionKey(p.fenAfter), recent: [] }));
      mv.count++;
      if (mv.recent.length < 3 && !mv.recent.includes(g.id)) mv.recent.push(g.id);
      mv[r]++;
      // Keep a node for the final position too, so its count and score are known.
      if (p.ply === Math.min(maxPly, g.plies.length)) {
        const ck = positionKey(p.fenAfter);
        const child = (nodes[ck] ??= { key: ck, fen: p.fenAfter, ply: p.ply, toMove: p.color === "w" ? "b" : "w", count: 0, w: 0, d: 0, l: 0, moves: [] });
        child.count++;
        child[r]++;
      }
    }
  }
  for (const n of Object.values(nodes)) n.moves.sort((a, b) => b.count - a.count);
  return { color, family, games: mine.length, ...total, root, nodes };
}

/** The most common path to every node (by following the most-played moves first). */
export function pathsFromRoot(rep: Repertoire): Record<string, { san: string; uci: string }[]> {
  const paths: Record<string, { san: string; uci: string }[]> = {};
  if (!rep.root) return paths;
  paths[rep.root] = [];
  // Breadth-first, so each node gets the shortest path; ties go to the more popular move.
  let frontier = [rep.root];
  while (frontier.length) {
    const next: string[] = [];
    for (const key of frontier) {
      for (const m of rep.nodes[key]?.moves ?? []) {
        if (paths[m.child]) continue;
        paths[m.child] = [...paths[key], { san: m.san, uci: m.uci }];
        next.push(m.child);
      }
    }
    frontier = next;
  }
  return paths;
}

/** The player's "spine": the most-played move at each step, while enough games still follow it. */
export function mainLine(rep: Repertoire, minGames = 2): { san: string; uci: string; count: number; key: string }[] {
  const out: { san: string; uci: string; count: number; key: string }[] = [];
  let key = rep.root;
  const seen = new Set<string>();
  while (key && !seen.has(key)) {
    seen.add(key);
    const top = rep.nodes[key]?.moves[0];
    if (!top || top.count < minGames) break;
    out.push({ san: top.san, uci: top.uci, count: top.count, key });
    key = top.child;
  }
  return out;
}

/** How often a position must come up before it is worth the engine's time and the player's attention. */
export function minCount(games: number): number {
  return Math.max(3, Math.ceil(games * 0.01));
}

/** Positions where the player is to move, seen often enough to matter, most frequent first. */
export function frequentPlayerNodes(rep: Repertoire, limit = 80): RepNode[] {
  const min = minCount(rep.games);
  return Object.values(rep.nodes)
    .filter((n) => n.toMove === rep.color && n.count >= min && n.moves.length > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

/** Drop rare branches so the tree is small enough to send to the browser for the drill. */
export function pruneRepertoire(rep: Repertoire, keepMin = 2): Repertoire {
  const nodes: Record<string, RepNode> = {};
  for (const n of Object.values(rep.nodes)) {
    if (n.count < keepMin && n.key !== rep.root) continue;
    nodes[n.key] = { ...n, moves: n.moves.filter((m) => m.count >= keepMin) };
  }
  return { ...rep, nodes };
}

// ---- Report shapes (filled in by openingScan.ts on the server, shown by the opening lab UI) ----

export const OPENING_REPORT_VERSION = 2; // 2: leaks carry a 30-day trend

export interface MoveVerdict {
  san: string;
  uci: string;
  count: number; // games where the player chose it here
  score: number; // player's score after it, %
  winLoss: number; // win% the move gives up versus Stockfish's best (0 = best)
  classification: "best" | "excellent" | "good" | "inaccuracy" | "mistake" | "blunder";
  isBest: boolean;
}

export interface NodeReport {
  key: string;
  fen: string;
  ply: number;
  count: number;
  score: number;
  evalCp: number | null; // white's point of view
  mate: number | null;
  best: { san: string; uci: string; line: string[] };
  alternatives: { san: string; uci: string; winLoss: number }[]; // other engine moves that are fine (< 3% off)
  verdicts: MoveVerdict[]; // the player's own moves here, most played first
}

export interface Leak {
  key: string;
  fen: string;
  path: { san: string; uci: string }[]; // how the player usually reaches it
  san: string; // what the player plays
  uci: string;
  count: number;
  share: number; // of the times they reached the position, %
  winLoss: number;
  classification: MoveVerdict["classification"];
  cost: number; // count x winLoss: how much this habit costs over all their games
  // A small engine preference where the player's results are fine: keep playing it, know the alternative.
  practical: boolean;
  scoreAfter: number; // player's score after their move, %
  bestSan: string;
  bestUci: string;
  bestLine: string[];
  recent: string[]; // game ids to review
  // The last 30 days: how often the player reached this position and how often they still played the habit.
  trend?: { faced: number; repeated: number; days: number };
  history?: LeakMonth[]; // last 12 months, attached when the report is served (not stored)
}

export interface Trouble {
  key: string; // the position after the opponent's reply (player to move)
  fen: string;
  path: { san: string; uci: string }[];
  san: string; // the opponent's reply
  count: number;
  score: number; // player's score after this reply
  baseline: number; // player's score in the whole opening
  usual: MoveVerdict | null; // what the player usually answers, judged by Stockfish
  bestSan: string | null;
  bestLine: string[];
  // When the player already answers well, the first of their usual moves further on that slips.
  nextSlip: { path: { san: string; uci: string }[]; san: string; winLoss: number; bestSan: string; count: number } | null;
}

export interface OpeningIdeas {
  fen: string;
  path: { san: string; uci: string }[]; // the player's main line up to this position
  moves: number; // full moves into the game
  evalCp: number | null; // white's view
  mate: number | null;
  enginePlan: string[]; // how Stockfish continues from here
  breaksYou: string[];
  breaksThem: string[];
  halfOpenYou: string[];
  halfOpenThem: string[];
  openFiles: string[];
  castled: { you: boolean; them: boolean };
  center: { you: number; them: number };
  undevelopedYou: string[];
  weakYou: string[];
  weakThem: string[];
  coach: { source: "gemini" | "ollama" | "claude"; model: string; summary: string; yourPlans: string[]; theirPlans: string[]; watchOut: string[]; unverifiedMoves: string[] } | null;
}

export interface OpeningReport {
  version: number;
  color: Color;
  family: string;
  games: number;
  w: number;
  d: number;
  l: number;
  score: number;
  createdAt: number;
  depth: number;
  mainLine: { san: string; uci: string; count: number; key: string; verdict: MoveVerdict | null }[];
  leaks: Leak[];
  strengths: Leak[]; // same shape: frequent moves where the player already matches the engine
  trouble: Trouble[];
  ideas: OpeningIdeas | null;
  nodes: Record<string, NodeReport>;
  tree: Repertoire; // pruned to branches seen at least twice
}

/** Leaks: frequent moves that give up real winning chances, costliest habit first. */
export function findLeaks(rep: Repertoire, reports: Record<string, NodeReport>, paths: Record<string, { san: string; uci: string }[]>): Leak[] {
  const baseline = scorePct(rep);
  const out: Leak[] = [];
  for (const nr of Object.values(reports)) {
    const node = rep.nodes[nr.key];
    if (!node) continue;
    for (const v of nr.verdicts) {
      if (v.count < 2 || v.winLoss < 5) continue;
      const mv = node.moves.find((m) => m.uci === v.uci);
      out.push({
        key: nr.key, fen: nr.fen, path: paths[nr.key] ?? [], san: v.san, uci: v.uci, count: v.count,
        share: Math.round((v.count / node.count) * 100), winLoss: v.winLoss, classification: v.classification,
        cost: Math.round(v.count * v.winLoss), scoreAfter: v.score,
        practical: v.winLoss < 10 && v.score >= baseline - 4,
        bestSan: nr.best.san, bestUci: nr.best.uci, bestLine: nr.best.line, recent: mv?.recent ?? [],
      });
    }
  }
  // Real leaks first (costliest habit first), then the "playable, but know this" ones.
  return out.sort((a, b) => Number(a.practical) - Number(b.practical) || b.cost - a.cost);
}

/** Strengths: positions the player reaches often and already handles like the engine. */
export function findStrengths(rep: Repertoire, reports: Record<string, NodeReport>, paths: Record<string, { san: string; uci: string }[]>): Leak[] {
  const min = minCount(rep.games);
  const out: Leak[] = [];
  for (const nr of Object.values(reports)) {
    const v = nr.verdicts[0];
    const node = rep.nodes[nr.key];
    if (!v || !node || v.count < min || v.winLoss >= 2 || nr.ply < 4) continue;
    out.push({
      key: nr.key, fen: nr.fen, path: paths[nr.key] ?? [], san: v.san, uci: v.uci, count: v.count,
      share: Math.round((v.count / node.count) * 100), winLoss: v.winLoss, classification: v.classification,
      cost: 0, practical: false, scoreAfter: v.score, bestSan: nr.best.san, bestUci: nr.best.uci, bestLine: nr.best.line,
      recent: node.moves[0]?.recent ?? [],
    });
  }
  return out.sort((a, b) => b.count - a.count);
}

/** Opponent replies after which the player scores clearly worse than in the opening overall. */
export function findTrouble(rep: Repertoire, reports: Record<string, NodeReport>, paths: Record<string, { san: string; uci: string }[]>): Trouble[] {
  const min = minCount(rep.games);
  const baseline = scorePct(rep);
  // Keyed by the resulting position: transpositions reach it through different replies.
  const byKey = new Map<string, Trouble & { weight: number }>();
  for (const node of Object.values(rep.nodes)) {
    if (node.toMove === rep.color || node.count < min) continue;
    for (const m of node.moves) {
      if (m.count < min) continue;
      const child = rep.nodes[m.child];
      // Score over everything that reached the position, not just this move order.
      const score = child ? scorePct(child) : scorePct(m);
      const count = child?.count ?? m.count;
      if (baseline - score < 8 || (byKey.get(m.child)?.count ?? 0) >= count) continue;
      const nr = reports[m.child];
      const usual = nr?.verdicts[0] ?? null;
      byKey.set(m.child, {
        key: m.child, fen: child?.fen ?? node.fen, path: paths[m.child] ?? [], san: m.san, count,
        score, baseline, usual, bestSan: nr?.best.san ?? null, bestLine: nr?.best.line ?? [],
        nextSlip: usual && usual.winLoss < 5 ? nextSlip(rep, reports, paths, m.child) : null,
        weight: (baseline - score) * count,
      });
    }
  }
  return [...byKey.values()].sort((a, b) => b.weight - a.weight).map((t) => {
    const { weight, ...rest } = t;
    void weight;
    return rest;
  });
}

/** Follow the most common continuation (up to 10 plies) to the first usual move of the player that slips. */
export function nextSlip(rep: Repertoire, reports: Record<string, NodeReport>, paths: Record<string, { san: string; uci: string }[]>, from: string): Trouble["nextSlip"] {
  let key = from;
  for (let i = 0; i < 10; i++) {
    const node = rep.nodes[key];
    const top = node?.moves[0];
    if (!node || !top || top.count < 2) return null;
    if (node.toMove === rep.color && i > 0) {
      const v = reports[key]?.verdicts.find((x) => x.uci === top.uci);
      if (v && v.winLoss >= 5) return { path: paths[key] ?? [], san: v.san, winLoss: v.winLoss, bestSan: reports[key].best.san, count: v.count };
    }
    key = top.child;
  }
  return null;
}

/** Stable id for a leak drill, used as its spaced-repetition key. */
export function leakId(color: Color, key: string, uci: string): string {
  let h = 5381;
  for (const ch of `${key}|${uci}`) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return `op-${color}-${h.toString(36)}`;
}

export interface RepertoireHit {
  ply: number; // the player's move in the game (1-based)
  kind: "leak" | "avoided"; // repeated a known habit, or played something better in a leak position
  san: string; // what they played in this game
  habit: string; // their usual move here
  habitCount: number;
  bestSan: string;
  winLoss: number; // what the habit costs
  family: string;
  color: Color;
  leakId: string;
}

/** Moves of a game that land on a known leak from the player's scanned openings (transpositions included). */
export function repertoireHits(game: Pick<Game, "userColor" | "plies">, reports: Pick<OpeningReport, "color" | "family" | "leaks">[]): RepertoireHit[] {
  if (!game.userColor) return [];
  const byKey = new Map<string, { leak: Leak; family: string }>();
  for (const r of reports) {
    if (r.color !== game.userColor) continue;
    for (const l of r.leaks) if (!l.practical && !byKey.has(l.key)) byKey.set(l.key, { leak: l, family: r.family });
  }
  const hits: RepertoireHit[] = [];
  for (const p of game.plies.slice(0, REP_MAX_PLY)) {
    if (p.color !== game.userColor) continue;
    const hit = byKey.get(positionKey(p.fenBefore));
    if (!hit) continue;
    const { leak, family } = hit;
    hits.push({
      ply: p.ply, kind: p.uci === leak.uci ? "leak" : "avoided", san: p.san, habit: leak.san, habitCount: leak.count,
      bestSan: leak.bestSan, winLoss: leak.winLoss, family, color: game.userColor, leakId: leakId(game.userColor, leak.key, leak.uci),
    });
  }
  return hits;
}

/** Leaks grouped by position: one position can hold several habits (different moves played there). */
function leaksByPosition<L extends { key: string }>(leaks: L[]): Map<string, L[]> {
  const m = new Map<string, L[]>();
  for (const l of leaks) (m.get(l.key) ?? m.set(l.key, []).get(l.key)!).push(l);
  return m;
}

export interface LeakMonth { month: string; faced: number; repeated: number } // month: "2026-07"

/** For each leak (keyed by key + uci), the last `months` calendar months (UTC, oldest first) of faced / repeated counts. */
export function leakHistory(games: Game[], report: Pick<OpeningReport, "color" | "leaks">, months = 12, now = Date.now()): Record<string, LeakMonth[]> {
  const d = new Date(now);
  const labels: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    labels.push(`${m.getUTCFullYear()}-${String(m.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  const index = new Map(labels.map((l, i) => [l, i]));
  const out: Record<string, LeakMonth[]> = {};
  for (const l of report.leaks) out[l.key + l.uci] = labels.map((month) => ({ month, faced: 0, repeated: 0 }));
  const byKey = leaksByPosition(report.leaks);
  for (const g of games) {
    if (g.userColor !== report.color) continue;
    const t = new Date(g.endTime * 1000);
    const i = index.get(`${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`);
    if (i === undefined) continue;
    for (const p of g.plies.slice(0, REP_MAX_PLY)) {
      if (p.color !== report.color) continue;
      for (const l of byKey.get(positionKey(p.fenBefore)) ?? []) {
        const m = out[l.key + l.uci][i];
        m.faced++;
        if (p.uci === l.uci) m.repeated++;
      }
    }
  }
  return out;
}

/** For each leak, how the player handled its position in recent games (newest data wins over old habits). */
export function leakTrends(games: Game[], report: Pick<OpeningReport, "color" | "family" | "leaks">, days = 30, now = Date.now()): Map<string, NonNullable<Leak["trend"]>> {
  const since = now / 1000 - days * 86_400;
  const out = new Map<string, NonNullable<Leak["trend"]>>();
  for (const l of report.leaks) out.set(l.key + l.uci, { faced: 0, repeated: 0, days });
  const byKey = leaksByPosition(report.leaks);
  for (const g of games) {
    if (g.endTime < since || g.userColor !== report.color) continue;
    for (const p of g.plies.slice(0, REP_MAX_PLY)) {
      if (p.color !== report.color) continue;
      for (const l of byKey.get(positionKey(p.fenBefore)) ?? []) {
        const t = out.get(l.key + l.uci)!;
        t.faced++;
        if (p.uci === l.uci) t.repeated++;
      }
    }
  }
  return out;
}

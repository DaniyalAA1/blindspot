// The opening lab, engine part: Stockfish judges the moves a player actually plays in their
// favourite openings. The tree and every count come from their games (openings.ts); this file
// only adds the engine's verdicts and the code-computed ideas. No AI here.
import { Chess } from "chess.js";
import { classify, evalWhiteWin, winPercent } from "./analyze";
import { analysePosition, POOL } from "./engine";
import { pawnBreaks, positionFacts } from "./facts";
import {
  OPENING_REPORT_VERSION, buildRepertoire, findLeaks, leakTrends, findStrengths, findTrouble, frequentPlayerNodes, mainLine,
  pathsFromRoot, positionKey, pruneRepertoire, scorePct,
  type MoveVerdict, type NodeReport, type OpeningIdeas, type OpeningReport, type Repertoire,
} from "./openings";
import { loadGames, loadPositionCache, savePositionCache } from "./store";
import type { Color, PositionEval } from "./types";

export const SCAN_DEPTH = 14;

type Evaluator = (fen: string, depth: number, multipv: number) => Promise<PositionEval>;

/** Engine evaluations, cached on disk per player. A deeper or wider cached search also answers. */
export async function cachedEvaluator(username: string): Promise<{ evaluate: Evaluator; flush: () => Promise<void> }> {
  const cache = await loadPositionCache(username);
  let dirty = 0;
  const evaluate: Evaluator = async (fen, depth, multipv) => {
    const k = positionKey(fen);
    for (const [d, m] of [[depth, multipv], [depth, 3], [16, multipv], [16, 3]] as const) {
      const hit = cache[`${k}|${d}|${m}`];
      if (hit && m >= multipv && d >= depth) return hit;
    }
    const e = await analysePosition(fen, depth, multipv);
    cache[`${k}|${depth}|${multipv}`] = e;
    if (++dirty % 20 === 0) await savePositionCache(username, cache);
    return e;
  };
  return { evaluate, flush: () => savePositionCache(username, cache) };
}

const forPlayer = (whiteWin: number, c: Color) => (c === "w" ? whiteWin : 100 - whiteWin);
const round1 = (x: number) => Math.round(x * 10) / 10;

function childFen(fen: string, uci: string): string | null {
  try {
    const c = new Chess(fen);
    c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return c.fen();
  } catch {
    return null;
  }
}

/** Judge every move the player has played (at least twice) in one position. */
async function judgeNode(rep: Repertoire, key: string, evaluate: Evaluator): Promise<NodeReport | null> {
  const node = rep.nodes[key];
  if (!node) return null;
  const before = await evaluate(node.fen, SCAN_DEPTH, 3);
  const top = before.lines[0];
  if (!top?.uci[0]) return null;
  const wBefore = forPlayer(evalWhiteWin(before), node.toMove);
  const lineWin = (uci: string) => {
    const l = before.lines.find((x) => x.uci[0] === uci);
    return l ? forPlayer(winPercent(l.cp, l.mate), node.toMove) : null;
  };
  const verdicts: MoveVerdict[] = [];
  for (const m of node.moves) {
    if (m.count < 2 && verdicts.length >= 1) continue;
    let wAfter = lineWin(m.uci);
    if (wAfter === null) {
      const fen = rep.nodes[m.child]?.fen ?? childFen(node.fen, m.uci);
      if (!fen) continue;
      wAfter = forPlayer(evalWhiteWin(await evaluate(fen, SCAN_DEPTH, 1)), node.toMove);
    }
    const winLoss = round1(Math.max(0, wBefore - wAfter));
    const isBest = m.uci === top.uci[0];
    verdicts.push({
      san: m.san, uci: m.uci, count: m.count, score: scorePct(m), winLoss, isBest,
      classification: classify(winLoss, isBest, 2) as MoveVerdict["classification"],
    });
  }
  return {
    key, fen: node.fen, ply: node.ply, count: node.count, score: scorePct(node),
    evalCp: top.cp, mate: top.mate,
    best: { san: top.san[0], uci: top.uci[0], line: top.san.slice(0, 8) },
    alternatives: before.lines.slice(1)
      .map((l) => ({ san: l.san[0], uci: l.uci[0], winLoss: round1(Math.max(0, wBefore - forPlayer(winPercent(l.cp, l.mate), node.toMove))) }))
      .filter((a) => a.san && a.winLoss < 3),
    verdicts,
  };
}

/** Structure, plans and the engine's continuation in the player's typical position. */
async function buildIdeas(rep: Repertoire, evaluate: Evaluator): Promise<OpeningIdeas | null> {
  // The spine of the repertoire, cut at move 8 so it is still "the opening".
  const spine = mainLine(rep, Math.max(2, Math.ceil(rep.games * 0.05))).slice(0, 16);
  if (spine.length < 4) return null;
  const last = spine[spine.length - 1];
  const fen = rep.nodes[last.key] && childFen(rep.nodes[last.key].fen, last.uci);
  if (!fen) return null;
  const facts = positionFacts(fen);
  const you = rep.color;
  const them: Color = you === "w" ? "b" : "w";
  const e = await evaluate(fen, 16, 1);
  const top = e.lines[0];
  return {
    fen,
    path: spine.map(({ san, uci }) => ({ san, uci })),
    moves: Math.ceil(spine.length / 2),
    evalCp: top?.cp ?? null,
    mate: top?.mate ?? null,
    enginePlan: top?.san.slice(0, 8) ?? [],
    breaksYou: pawnBreaks(fen, you),
    breaksThem: pawnBreaks(fen, them),
    halfOpenYou: facts.halfOpenFiles[you],
    halfOpenThem: facts.halfOpenFiles[them],
    openFiles: facts.openFiles,
    castled: { you: facts[you].castled, them: facts[them].castled },
    center: { you: facts[you].centerControl, them: facts[them].centerControl },
    undevelopedYou: facts[you].undevelopedMinors,
    weakYou: facts[you].weakSquares.slice(0, 6),
    weakThem: facts[them].weakSquares.slice(0, 6),
    coach: null,
  };
}

export async function scanOpening(
  username: string,
  color: Color,
  family: string,
  onProgress?: (done: number, total: number) => void,
): Promise<OpeningReport> {
  const allGames = await loadGames(username);
  const rep = buildRepertoire(allGames, color, family);
  if (!rep.games) throw new Error(`No games found for ${family} as ${color === "w" ? "White" : "Black"}`);
  const paths = pathsFromRoot(rep);
  const { evaluate, flush } = await cachedEvaluator(username);

  // Positions the player reaches often, plus the ones right after an opponent reply that hurts them.
  const keys = new Set(frequentPlayerNodes(rep, 70).map((n) => n.key));
  for (const t of findTrouble(rep, {}, paths).slice(0, 10)) if (rep.nodes[t.key]?.moves.length) keys.add(t.key);
  const todo = [...keys];
  const reports: Record<string, NodeReport> = {};
  let done = 0;
  onProgress?.(0, todo.length + 1);
  // One position per engine in the pool at a time.
  for (let i = 0; i < todo.length; i += POOL.size) {
    await Promise.all(todo.slice(i, i + POOL.size).map(async (k) => {
      const r = await judgeNode(rep, k, evaluate);
      if (r) reports[k] = r;
      onProgress?.(++done, todo.length + 1);
    }));
  }
  const ideas = await buildIdeas(rep, evaluate);
  onProgress?.(todo.length + 1, todo.length + 1);
  await flush();

  const leaks = findLeaks(rep, reports, paths).slice(0, 15);
  const trends = leakTrends(allGames, { color, family, leaks });
  for (const l of leaks) l.trend = trends.get(l.key + l.uci);

  return {
    version: OPENING_REPORT_VERSION,
    color, family,
    games: rep.games, w: rep.w, d: rep.d, l: rep.l, score: scorePct(rep),
    createdAt: Date.now(),
    depth: SCAN_DEPTH,
    mainLine: mainLine(rep).slice(0, 20).map((m) => ({
      ...m, verdict: reports[m.key]?.verdicts.find((v) => v.uci === m.uci) ?? null,
    })),
    leaks,
    strengths: findStrengths(rep, reports, paths).slice(0, 6),
    trouble: findTrouble(rep, reports, paths).slice(0, 8),
    ideas,
    nodes: reports,
    tree: pruneRepertoire(rep),
  };
}

/** Judge one move the player tries in the drill: Stockfish's verdict plus its preferred reply. */
export async function judgeMove(username: string, fen: string, uci: string) {
  const chess = new Chess(fen);
  const mover = chess.turn() as Color;
  let san: string;
  try {
    san = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch {
    return null;
  }
  const { evaluate, flush } = await cachedEvaluator(username);
  const before = await evaluate(fen, SCAN_DEPTH, 3);
  const top = before.lines[0];
  const wBefore = forPlayer(evalWhiteWin(before), mover);
  const inLines = before.lines.find((l) => l.uci[0] === uci);
  const after = await evaluate(chess.fen(), SCAN_DEPTH, 1);
  const wAfter = inLines ? forPlayer(winPercent(inLines.cp, inLines.mate), mover) : forPlayer(evalWhiteWin(after), mover);
  await flush();
  const winLoss = round1(Math.max(0, wBefore - wAfter));
  const isBest = top?.uci[0] === uci;
  return {
    san, uci, isBest, winLoss,
    classification: classify(winLoss, isBest, 2),
    bestSan: top?.san[0] ?? null,
    bestUci: top?.uci[0] ?? null,
    bestLine: top?.san.slice(0, 6) ?? [],
    alternatives: before.lines.slice(1).filter((l) => wBefore - forPlayer(winPercent(l.cp, l.mate), mover) < 3).map((l) => l.san[0]),
    reply: after.lines[0] ? { san: after.lines[0].san[0] ?? null, uci: after.lines[0].uci[0] ?? null } : null,
  };
}

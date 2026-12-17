// Builds the player's lessons from their reviewed games (server only).
// Stockfish judged every move; facts.ts says what happened on the board; concepts.ts says what idea it
// teaches. Every sentence in an example is written by code from those facts.
import { findChances } from "./chances";
import { CONCEPTS, primaryConcept, type Concept, type ConceptKey } from "./concepts";
import { Chess } from "chess.js";
import { conceptFacts, hangingPieces, moveFacts, moveIdea, NAME, type ConceptFact } from "./facts";
import { fitHalfLife, rankLessons, type HalfLifeFit, type LessonMoment, type LessonRank } from "./lessons";
import { loadMoments, type MomentPuzzle } from "./moments";
import { parseTimeControl } from "./pgn";
import { BACKFILL_DEPTH } from "./backfillPlan";
import { confirming } from "./confirmExamples";
import { loadReviewDigests, reviewGeneration } from "./reviewIndex";
import { listAnalyzedIds, loadAnalysis, loadGame, loadGameMap } from "./store";
import { dueOrder, type TrainItem } from "./training";

export interface LessonExample {
  key: string;
  gameId: string;
  ply: number;
  fen: string;
  color: "w" | "b";
  moveLabel: string; // "14.Nh4" or "9...Qh4"
  san: string;
  bestSan: string;
  winLoss: number;
  opponent: string;
  date: number; // unix seconds
  playedLine: string[]; // uci: the move played, then how the game could go
  playedSan: string[];
  bestLine: string[]; // uci: Stockfish's move and continuation
  bestSan2: string[];
  notes: string[]; // code-written sentences: what happened, and what the better move does
  squares: string[]; // to highlight
  arrows: { from: string; to: string }[];
  gameHref: string;
  deep: boolean; // its game's review was at full engine depth
  era: "now" | "then"; // "then": the same mistake from over a year ago
}

export type LessonView = Omit<LessonRank, "examples" | "practice" | "then"> & {
  info: Concept;
  exampleViews: LessonExample[];
  items: TrainItem[]; // the test: due positions of this concept from the player's games
  total: number; // all its positions, due or not
};

export interface LessonsPayload {
  reviewedGames: number;
  mistakes: number; // reviewed mistakes considered
  lessons: LessonView[];
  confirming: number; // example games being re-reviewed at full depth right now
  halfLife: { days: number | null; fitted: boolean; checks: number; gain: number; tied: boolean }; // null days = no decay
}

const num = (moveNumber: number, color: "w" | "b", san: string) => `${moveNumber}${color === "w" ? "." : "..."}${san}`;

/** Concept facts for a reviewed mistake, cached by position + moves (pure function of its inputs). */
const factCache = new Map<string, ConceptFact[]>();
export function factsFor(m: Pick<MomentPuzzle, "fen" | "uci" | "bestUci">): ConceptFact[] {
  const k = `${m.fen}|${m.uci}|${m.bestUci}`;
  let v = factCache.get(k);
  if (!v) {
    try { v = conceptFacts(m.fen, m.uci, m.bestUci); } catch { v = []; }
    factCache.set(k, v);
  }
  return v;
}

// An example card is a pure function of its game's review: cache it until that review changes (the digest's
// mtime). Keeps the lessons page fast while the history review writes a game every few seconds.
const viewCache: Map<string, LessonExample | null> =
  ((globalThis as { __blindspotLessonViews?: Map<string, LessonExample | null> }).__blindspotLessonViews ??= new Map());

async function cachedExampleView(username: string, m: MomentPuzzle, concept: ConceptKey, era: "now" | "then", t: number): Promise<LessonExample | null> {
  const k = `${username.toLowerCase()}|${m.gameId}:${m.ply}|${concept}|${era}|${t}`;
  if (viewCache.has(k)) return viewCache.get(k)!;
  const v = await exampleView(username, m, concept, era);
  if (viewCache.size >= 500) viewCache.delete(viewCache.keys().next().value!);
  viewCache.set(k, v);
  return v;
}

async function exampleView(username: string, m: MomentPuzzle, concept: ConceptKey, era: "now" | "then" = "now"): Promise<LessonExample | null> {
  const [game, analysis] = await Promise.all([loadGame(username, m.gameId), loadAnalysis(username, m.gameId)]);
  const a = analysis?.plies[m.ply - 1];
  const ply = game?.plies[m.ply - 1];
  if (!game || !analysis || !a || !ply) return null;
  const f = moveFacts(ply, a, game.plies[m.ply], parseTimeControl(game.timeControl)?.base ?? null);
  const played = f.lines.find((l) => l.label === "played");
  const best = f.lines.find((l) => l.label === "best");
  const facts = factsFor(m).filter((c) => c.id === concept);

  const notes: string[] = [];
  const squares: string[] = [];
  const arrows: { from: string; to: string }[] = [];
  if (concept === "what-changed") {
    const c = findChances(analysis.plies, game.userColor).find((x) => x.replyPly === m.ply);
    if (c) {
      const op = game.plies[c.oppPly - 1];
      notes.push(`Your opponent had just played ${num(op.moveNumber, op.color, c.oppSan)}, a mistake worth +${c.gift}% to you.`);
      arrows.push({ from: op.uci.slice(0, 2), to: op.uci.slice(2, 4) });
      // What their move changed: their pieces that were safe before it and are loose after it.
      const was = new Set(hangingPieces(new Chess(op.fenBefore), op.color).map((h) => h.square));
      const loose = hangingPieces(new Chess(op.fenAfter), op.color).filter((h) => !was.has(h.square));
      if (loose.length) {
        notes.push(`What changed: it left ${loose.map((h) => `their ${NAME[h.piece]} on ${h.square}`).join(" and ")} loose.`);
        squares.push(...loose.map((h) => h.square));
      }
    }
  }
  for (const c of facts) {
    notes.push(c.text);
    squares.push(...c.squares);
    arrows.push(...c.arrows);
  }
  if (!facts.length && f.played.leftHanging.length) {
    notes.push(`${m.san} left ${f.played.leftHanging.map((h) => `your ${NAME[h.piece]} on ${h.square}`).join(" and ")} without enough protection.`);
    squares.push(...f.played.leftHanging.map((h) => h.square));
  }
  if (f.played.allowsThreat && f.played.threatNotes.length) notes.push(`After ${m.san}, ${f.played.threatNotes.join("; ")}.`);
  else if (played && played.sanLine.length > 1) {
    const swing = played.notes.find((n) => n.startsWith("After this line"));
    notes.push(`Stockfish's answer to ${m.san}: ${played.sanLine.slice(1, 5).join(" ")}${swing ? `. ${swing.replace("After this line", "At the end of it,")}` : ""}.`);
  }
  const idea = m.bestUci ? moveIdea(m.fen, m.bestUci) : null;
  notes.push(`Better was ${m.bestSan}${idea ? ` (${idea.text})` : ""}. Your move gave up ${m.winLoss}% win chance.`);
  if (best && best.sanLine.length > 1) {
    const swing = best.notes.find((n) => n.startsWith("After this line"));
    notes.push(`Stockfish's line: ${best.sanLine.slice(0, 5).join(" ")}${swing ? `. ${swing.replace("After this line", "At the end of it,")}` : ""}.`);
  }

  return {
    key: `${m.gameId}:${m.ply}`,
    gameId: m.gameId,
    ply: m.ply,
    fen: m.fen,
    color: m.color,
    moveLabel: num(m.moveNumber, m.color, m.san),
    san: m.san,
    bestSan: m.bestSan ?? "",
    winLoss: m.winLoss,
    opponent: m.opponent,
    date: m.endTime,
    playedLine: (played?.uciLine ?? [m.uci]).slice(0, 4),
    playedSan: (played?.sanLine ?? [m.san]).slice(0, 4),
    bestLine: (best?.uciLine ?? (m.bestUci ? [m.bestUci] : [])).slice(0, 4),
    bestSan2: (best?.sanLine ?? (m.bestSan ? [m.bestSan] : [])).slice(0, 4),
    notes,
    squares: [...new Set(squares)],
    arrows,
    gameHref: `/review/${encodeURIComponent(username)}/${m.gameId}?ply=${m.ply}`,
    deep: analysis.depth > BACKFILL_DEPTH,
    era,
  };
}

// The fit backtests a year of history: redo it only when the reviews change.
const FIT_VERSION = 2; // bump when HalfLifeFit changes shape: the cache outlives dev hot reloads
const fitCache: Map<string, { gen: number; v: number; fit: HalfLifeFit }> =
  ((globalThis as { __blindspotHalfLife?: Map<string, { gen: number; v: number; fit: HalfLifeFit }> }).__blindspotHalfLife ??= new Map());

function cachedFit(username: string, lm: LessonMoment[], reviewed: { endTime: number }[]): HalfLifeFit {
  const k = username.toLowerCase();
  const gen = reviewGeneration(username);
  const hit = fitCache.get(k);
  // While the history review runs the generation moves every few seconds; refit at most every 25 games.
  if (hit && hit.v === FIT_VERSION && (hit.gen === gen || (gen - hit.gen < 25 && hit.fit.checks > 0))) return hit.fit;
  const fit = fitHalfLife(lm, reviewed);
  fitCache.set(k, { gen, v: FIT_VERSION, fit });
  return fit;
}

export async function buildLessons(username: string, max = 6): Promise<LessonsPayload> {
  const [moments, ids, digests] = await Promise.all([loadMoments(username), listAnalyzedIds(username), loadReviewDigests(username)]);
  const byId = await loadGameMap(username);
  const reviewed = ids.map((id) => byId.get(id)).filter((g) => g !== undefined).map((g) => ({ gameId: g.id, endTime: g.endTime }));

  const usable = moments.filter((m) => m.winLoss >= 7 && m.bestUci);
  const byKey = new Map<string, MomentPuzzle>();
  const lm: LessonMoment[] = [];
  for (const m of usable) {
    const facts = factsFor(m);
    const concept = primaryConcept(m.tags, facts.map((c) => c.id));
    if (!concept) continue;
    const key = `${m.gameId}:${m.ply}`;
    byKey.set(key, m);
    lm.push({
      key, gameId: m.gameId, endTime: m.endTime, winLoss: m.winLoss, concept,
      specific: facts.some((c) => c.id === concept),
      solved: m.puzzle ? m.puzzle.streak > 0 : null,
      deep: m.depth > BACKFILL_DEPTH,
    });
  }

  const fit = cachedFit(username, lm, reviewed);
  const ranks = rankLessons(lm, reviewed, { max, halfLife: fit.days });
  const u = encodeURIComponent(username);
  const lessons = await Promise.all(ranks.map(async (r): Promise<LessonView> => {
    const view = (k: string, era: "now" | "then") => {
      const m = byKey.get(k)!;
      return cachedExampleView(username, m, r.concept, era, digests[m.gameId]?.t ?? 0);
    };
    const views = r.examples.map((k) => view(k, "now"));
    if (r.then) views.push(view(r.then, "then"));
    const exampleViews = (await Promise.all(views)).filter((x) => x !== null);
    const items: TrainItem[] = r.practice.map((k) => byKey.get(k)!).map((m) => ({
      id: `m:${m.gameId}:${m.ply}`,
      puzzleKey: `${m.gameId}:${m.ply}`,
      source: "blindspot" as const,
      fen: m.fen,
      color: m.color,
      title: `${CONCEPTS[r.concept].title}: vs ${m.opponent}`,
      context: `In the game you played ${num(m.moveNumber, m.color, m.san)} and gave up ${m.winLoss}% win chance. Use the idea: ${CONCEPTS[r.concept].ask[0]}`,
      cost: m.winLoss,
      timeLimit: null,
      gameHref: `/review/${u}/${m.gameId}?ply=${m.ply}`,
      puzzle: m.puzzle,
      goodUcis: m.bestUci ? [m.bestUci] : [],
      learnable: null,
      playedUci: m.uci,
    }));
    const { examples: _examples, practice: _practice, then: _then, ...rest } = r; // eslint-disable-line @typescript-eslint/no-unused-vars
    return { ...rest, info: CONCEPTS[r.concept], exampleViews, items: dueOrder(items).slice(0, 8), total: items.length };
  }));
  return {
    reviewedGames: reviewed.length, mistakes: lm.length, lessons, confirming: confirming(username),
    halfLife: { days: Number.isFinite(fit.days) ? fit.days : null, fitted: fit.fitted, checks: fit.checks, gain: fit.gain, tied: fit.tied },
  };
}

/** Games behind lesson examples that only have a quick review. */
export function shallowExampleGames(p: LessonsPayload): string[] {
  // "Then" examples are only for comparison: they don't wait on the engine.
  return [...new Set(p.lessons.flatMap((l) => l.exampleViews.filter((e) => !e.deep && e.era === "now").map((e) => e.gameId)))];
}

// "Ask the coach" (server only). The player asks a question about a position from their game. Code
// reads the moves it names and checks they are legal; Stockfish judges each one; code describes what
// happens in each line (facts.ts). Only then does the free AI answer, from those facts alone.
// Sentences naming moves that are not in the facts are dropped; with no AI, a rules answer is built.
import { Chess } from "chess.js";
import { z } from "zod";
import { classify, evalWhiteWin, winPercent } from "./analyze";
import { movesInQuestion, unverified } from "./ask";
import { analysePosition } from "./engine";
import { askCoachJson, PIECE_MOVE } from "./explain";
import { conceptFacts, lineOutcome, moveFacts, moveIdea, NAME, positionFacts } from "./facts";
import { parseTimeControl } from "./pgn";
import type { Classification, Color, Game, GameAnalysis, PositionEval } from "./types";

export interface CheckedMove {
  san: string;
  uci: string;
  winChance: number; // for the side to move, after this move (0-100)
  winLoss: number; // compared with Stockfish's best
  classification: Classification;
  isBest: boolean;
  isPlayed: boolean;
  line: { san: string[]; uci: string[] }; // the move, then Stockfish's best play for both sides
  notes: string[]; // what happens in that line (code)
  idea: string | null;
}

export interface CoachAnswer {
  question: string;
  sentences: string[];
  source: string; // "gemini" | "ollama" | "rules"
  model: string | null;
  dropped: number; // sentences removed because they named moves we could not verify
  checked: CheckedMove[]; // the moves the question named, plus the played and best moves for reference
  illegal: string[];
  aiError: string | null;
  cached?: boolean; // served from the saved answers
}

export interface Turn { q: string; a: string }

const AnswerSchema = z.object({ sentences: z.array(z.string()).min(1).max(5) });

const SYSTEM = `You are a warm, clear chess coach answering a club player's question about one position from their own game.
You get the question and facts that were verified by code and by the Stockfish engine: the moves the question names, how good each one is (win chance for the side to move), Stockfish's line after each, and what happens in that line.
Answer the question directly in 2 to 5 short sentences, as a good teacher would at the board. Explain the reason in plain words (what the move allows, what it gives up, what the better move achieves), and when it helps, the general idea behind it.
Rules: use only the facts given. Mention only moves that appear in the facts, never invent moves, variations, threats or evaluations, and never contradict the engine. If the facts can't answer the question, say what they do show. Speak to the player as "you". No markdown, no lists.`;

const forMover = (whiteWin: number, mover: Color) => (mover === "w" ? whiteWin : 100 - whiteWin);
const pct = (x: number) => Math.round(x);

async function checkMove(fen: string, mover: Color, uci: string, bestWin: number, before: PositionEval, played: string, best: string): Promise<CheckedMove> {
  const chess = new Chess(fen);
  const mv = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  // Use the stored multi-line search when it already covers this move; otherwise search after it.
  const known = before.lines.find((l) => l.uci[0] === uci);
  let winChance: number;
  let line: string[];
  let evalLine;
  if (known) {
    winChance = forMover(winPercent(known.cp, known.mate), mover);
    line = known.uci;
    evalLine = known;
  } else {
    const after = await analysePosition(chess.fen(), 16, 1);
    winChance = forMover(evalWhiteWin(after), mover);
    line = [uci, ...(after.lines[0]?.uci ?? [])];
    evalLine = after.lines[0];
  }
  const isBest = uci === best;
  const winLoss = isBest ? 0 : Math.max(0, bestWin - winChance);
  const outcome = lineOutcome("alternative", fen, mover, line, evalLine, positionFacts(fen));
  const concepts = conceptFacts(fen, uci, best).map((c) => c.text);
  return {
    san: mv.san, uci, winChance: pct(winChance), winLoss: Math.round(winLoss * 10) / 10,
    classification: classify(winLoss, isBest, new Chess(fen).moves().length),
    isBest, isPlayed: uci === played,
    line: { san: outcome.sanLine, uci: outcome.uciLine },
    notes: [...concepts, ...outcome.notes.filter((n) => !n.startsWith("Center control"))],
    idea: moveIdea(fen, uci)?.text ?? null,
  };
}

function rulesAnswer(asked: CheckedMove[], best: CheckedMove): string[] {
  const out: string[] = [];
  for (const m of asked.length ? asked : [best]) {
    const reply = m.line.san[1];
    if (m.isBest) out.push(`${m.san} is Stockfish's top move here${m.idea ? `: ${m.idea}` : ""}.`);
    else if (m.winLoss < 5) out.push(`${m.san} is fine: it keeps almost all of your winning chances (${m.winChance}%).`);
    else out.push(`${m.san} gives up ${Math.round(m.winLoss)}% win chance${reply ? `, because of ${reply}` : ""}. ${m.notes[0] ? m.notes[0] + "." : ""}`.trim());
  }
  if (!asked.some((m) => m.isBest)) out.push(`Stockfish prefers ${best.san}${best.idea ? ` (${best.idea})` : ""}, keeping ${best.winChance}% win chance.`);
  return out;
}

/** `onChecked` gets Stockfish's verdicts as soon as they are ready, before the (slower) coach answers. */
export async function askCoach(
  game: Game, analysis: GameAnalysis, ply: number, question: string, history: Turn[], useAI = true,
  onChecked?: (c: Pick<CoachAnswer, "checked" | "illegal">) => void,
): Promise<CoachAnswer> {
  const gp = game.plies[ply - 1];
  const a = analysis.plies[ply - 1];
  const fen = gp.fenBefore;
  const mover = gp.color;
  const bestUci = a.bestUci;
  const bestWin = forMover(evalWhiteWin(a.evalBefore), mover);

  const { legal, illegal } = movesInQuestion(fen, question);
  const wanted = [...legal.map((m) => m.uci)];
  for (const u of [a.uci, bestUci]) if (!wanted.includes(u)) wanted.push(u);
  const checked: CheckedMove[] = [];
  for (const u of wanted) checked.push(await checkMove(fen, mover, u, bestWin, a.evalBefore, a.uci, bestUci));
  const asked = checked.filter((c) => legal.some((m) => m.uci === c.uci));
  const best = checked.find((c) => c.isBest)!;
  onChecked?.({ checked, illegal });

  // The same facts the move explanation uses: what the played move left hanging, the threat it allowed.
  const facts = moveFacts(gp, a, game.plies[ply], parseTimeControl(game.timeControl)?.base ?? null);
  const describe = (c: CheckedMove) => ({
    move: c.san,
    role: [c.isPlayed && "the move played in the game", c.isBest && "Stockfish's top move", asked.includes(c) && "asked about"].filter(Boolean).join(", "),
    verdict: c.classification,
    winChanceAfter: `${c.winChance}%`,
    winChanceLostVsBest: `${c.winLoss}%`,
    idea: c.idea,
    stockfishLine: c.line.san.join(" "),
    whatHappensInTheLine: c.notes.slice(0, 8),
  });
  const payload = {
    question,
    position: { toMove: mover === "w" ? "White" : "Black", player: game.userColor === mover ? "you" : "your opponent", moveNumber: gp.moveNumber, phase: facts.phase },
    moves: checked.map(describe),
    notLegalHere: illegal,
    playedMoveFacts: {
      leftHanging: facts.played.leftHanging.map((p) => `${NAME[p.piece]} on ${p.square}`),
      opponentBestReply: facts.played.allowsThreat,
      whatThatReplyDoes: facts.played.threatNotes,
    },
    earlierInThisConversation: history.slice(-3),
  };

  const known = new Set<string>();
  for (const c of checked) for (const m of [...c.line.san, ...c.notes.flatMap((n) => n.match(PIECE_MOVE) ?? [])]) known.add(m.replace(/[+#!?]/g, ""));
  if (facts.played.allowsThreat) known.add(facts.played.allowsThreat.replace(/[+#]/g, ""));
  for (const n of facts.played.threatNotes) for (const m of n.match(PIECE_MOVE) ?? []) known.add(m.replace(/[+#]/g, ""));

  const base = { question, checked, illegal };
  if (useAI) {
    try {
      const { data, source, model } = await askCoachJson(SYSTEM, `Answer the player's question. Data:\n\n${JSON.stringify(payload, null, 1)}`, AnswerSchema);
      const keep = data.sentences.map((s) => s.trim()).filter((s) => s && unverified(s, known).length === 0);
      if (keep.length) return { ...base, sentences: keep, source, model, dropped: data.sentences.length - keep.length, aiError: null };
      return { ...base, sentences: rulesAnswer(asked, best), source: "rules", model: null, dropped: data.sentences.length, aiError: "The coach's answer named moves that weren't checked, so it was replaced." };
    } catch (e) {
      return { ...base, sentences: rulesAnswer(asked, best), source: "rules", model: null, dropped: 0, aiError: e instanceof Error ? e.message : String(e) };
    }
  }
  return { ...base, sentences: rulesAnswer(asked, best), source: "rules", model: null, dropped: 0, aiError: null };
}

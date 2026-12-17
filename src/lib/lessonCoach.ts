// The coach's take on a lesson example: the free AI links what happened in this position (code-written
// notes, Stockfish's lines) to the lesson's principle in plain words. It explains only what it is
// handed; sentences naming moves that are not in the data are dropped, and the source is labelled.
import { z } from "zod";
import type { Concept } from "./concepts";
import { askCoachJson, PIECE_MOVE } from "./explain";
import type { LessonExample } from "./lessonData";

export interface CoachTake {
  text: string[]; // sentences that passed the checks
  source: string;
  model: string;
  dropped: number; // sentences removed because they named moves we could not verify
}

const TakeSchema = z.object({ sentences: z.array(z.string()).min(1).max(4) });

const SYSTEM = `You are a warm, clear chess coach teaching one idea at a time to a club player.
You get one position from the player's own game, the facts about what happened (verified by code and the engine), and the lesson's principle.
Write 2 to 4 short sentences that connect this specific moment to the principle, the way a good teacher would at the board: what the player's move did in terms of the idea, and what the better move does in terms of the idea. Speak to the player as "you".
Rules: mention only moves that appear in the data, never invent variations or facts, never contradict the engine. Square names are fine. No markdown, no lists.`;

/** Moves named in a sentence that are not in the example's data. */
export function unknownMoves(sentence: string, ex: LessonExample): string[] {
  const known = new Set([ex.san, ex.bestSan, ...ex.playedSan, ...ex.bestSan2].map((m) => m.replace(/[+#!?]/g, "")));
  for (const n of ex.notes) for (const m of n.match(PIECE_MOVE) ?? []) known.add(m.replace(/[+#]/g, ""));
  return (sentence.match(PIECE_MOVE) ?? []).map((m) => m.replace(/[+#]/g, "")).filter((m) => !known.has(m));
}

export async function coachTake(ex: LessonExample, concept: Concept): Promise<CoachTake> {
  const payload = {
    lesson: { title: concept.title, principle: concept.principle, idea: concept.idea },
    moment: {
      youPlayed: ex.moveLabel,
      youWere: ex.color === "w" ? "White" : "Black",
      winChanceLost: `${ex.winLoss}%`,
      engineBest: ex.bestSan,
      ifYouPlayYourMove: ex.playedSan.join(" "),
      engineLine: ex.bestSan2.join(" "),
      verifiedFacts: ex.notes,
    },
  };
  const { data, source, model } = await askCoachJson(SYSTEM, `Explain this moment through the lesson. Data:\n\n${JSON.stringify(payload, null, 1)}`, TakeSchema);
  const keep = data.sentences.map((s) => s.trim()).filter((s) => s && unknownMoves(s, ex).length === 0);
  return { text: keep, source, model, dropped: data.sentences.length - keep.length };
}

// The opening coach: turns a verified opening report into plain-language plans. AI goes last:
// it only sees the player's own counts, Stockfish's verdicts and code-computed facts, and any move
// it names that is not in that data is flagged to the player.
import { z } from "zod";
import { PIECE_MOVE, askCoachJson } from "./explain";
import type { OpeningIdeas, OpeningReport } from "./openings";

const IdeasSchema = z.object({
  summary: z.string(),
  yourPlans: z.array(z.string()),
  theirPlans: z.array(z.string()),
  watchOut: z.array(z.string()),
});

const SYSTEM = `You are Blindspot, a warm, concrete chess coach. A club player wants to KEEP playing their favourite opening but understand it better: its ideas, where they personally go wrong, and how to improve. You are given data from their own games and from Stockfish. It is all verified.

Hard rules:
1. Only mention moves that appear in the data (main line, engine plan, leaks, trouble replies, best moves). Never invent variations or opening theory names you are not given.
2. Only state structural facts given in "position" (pawn breaks, files, castling, center control, weak squares). Pawn breaks are written like "f2-f4": that means the pawn on f2 can go to f4 and strike an enemy pawn.
3. Never contradict the engine. A "playable" leak is a small engine preference where the player's results are fine: frame it as "worth knowing", not as a mistake.
4. Speak to the player as "you". Be specific to THEIR games (use the counts). No markdown, no headings.

Fields:
- summary: 2-3 sentences: what kind of game this opening gives them, how they score, and the single most valuable fix.
- yourPlans: 2-4 short plans for their side in their typical position, each tied to a given break, file or piece.
- theirPlans: 2-3 things opponents aim for (from the opponent's breaks and the trouble replies).
- watchOut: 2-4 concrete, personal warnings drawn from the leaks and trouble replies, each naming the position by its moves and the better move.`;

function knownMoves(r: OpeningReport): Set<string> {
  const known = new Set<string>();
  const add = (s: string | null | undefined) => s && known.add(s.replace(/[+#!?]/g, ""));
  for (const n of Object.values(r.tree.nodes)) for (const m of n.moves) add(m.san);
  for (const n of Object.values(r.nodes)) { n.best.line.forEach(add); n.alternatives.forEach((a) => add(a.san)); }
  r.ideas?.enginePlan.forEach(add);
  return known;
}

export async function coachOpening(r: OpeningReport): Promise<NonNullable<OpeningIdeas["coach"]>> {
  const side = r.color === "w" ? "White" : "Black";
  const ln = (p: { san: string }[]) => p.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}.` : "") + m.san).join(" ");
  const payload = {
    opening: r.family, playsAs: side, games: r.games, score: `${r.score}% (${r.w}W ${r.d}D ${r.l}L)`,
    yourMainLine: r.mainLine.slice(0, 14).map((m) => `${m.san} (${m.count} games${m.verdict && m.verdict.winLoss >= 5 ? `, engine prefers another move: -${m.verdict.winLoss}% win chance` : ""})`),
    typicalPosition: r.ideas && {
      afterMoves: ln(r.ideas.path),
      evalForWhite: r.ideas.mate !== null ? `mate in ${r.ideas.mate}` : r.ideas.evalCp !== null ? (r.ideas.evalCp / 100).toFixed(2) : null,
      stockfishContinues: r.ideas.enginePlan.join(" "),
      yourPawnBreaks: r.ideas.breaksYou, theirPawnBreaks: r.ideas.breaksThem,
      yourHalfOpenFiles: r.ideas.halfOpenYou, theirHalfOpenFiles: r.ideas.halfOpenThem, openFiles: r.ideas.openFiles,
      castled: r.ideas.castled, centerControl: r.ideas.center, yourUndevelopedMinors: r.ideas.undevelopedYou,
      yourWeakSquares: r.ideas.weakYou, theirWeakSquares: r.ideas.weakThem,
    },
    leaks: r.leaks.slice(0, 6).map((l) => ({
      after: ln(l.path), youPlay: l.san, times: l.count, winChanceLost: l.winLoss, stockfishPrefers: l.bestSan,
      stockfishLine: l.bestLine.slice(0, 5).join(" "), yourScoreAfter: `${l.scoreAfter}%`, playable: l.practical,
    })),
    troubleReplies: r.trouble.slice(0, 4).map((t) => ({
      after: ln(t.path), games: t.count, yourScore: `${t.score}% vs ${t.baseline}% overall`,
      youUsuallyAnswer: t.usual?.san ?? null, yourAnswerCosts: t.usual?.winLoss ?? null, stockfishPrefers: t.bestSan,
      laterSlip: t.nextSlip ? `${ln(t.nextSlip.path)}: you play ${t.nextSlip.san} (-${t.nextSlip.winLoss}%), better ${t.nextSlip.bestSan}` : null,
    })),
    strengths: r.strengths.slice(0, 3).map((s) => `${ln(s.path)} ${s.san}: you play the engine's choice (${s.count} games)`),
  };
  const { data, source, model } = await askCoachJson(SYSTEM, `Coach me on my opening. Data:\n\n${JSON.stringify(payload, null, 1)}`, IdeasSchema);
  const text = [data.summary, ...data.yourPlans, ...data.theirPlans, ...data.watchOut].join(" ");
  const known = knownMoves(r);
  const unverifiedMoves = [...new Set((text.match(PIECE_MOVE) ?? []).map((m) => m.replace(/[+#]/g, "")).filter((m) => !known.has(m)))];
  return { source, model, ...data, unverifiedMoves };
}

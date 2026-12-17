import { askCoach, type CoachAnswer, type Turn } from "@/lib/askCoach";
import { bad, cleanUsername, ndjsonStream } from "@/lib/http";
import { askKey } from "@/lib/ask";
import { loadAnalysis, loadAskCache, loadGame, saveAskCache } from "@/lib/store";

const MAX_CACHED = 500;

// Ask the coach about a position: { username, id, ply, question, history?, ai? }, streamed as NDJSON. `ply` is the move
// about to be played in the position asked about (the position is the one before it).
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const username = cleanUsername(body.username);
  const id = typeof body.id === "string" ? body.id : null;
  const ply = Number(body.ply);
  const question = typeof body.question === "string" ? body.question.trim().slice(0, 400) : "";
  if (!username || !id || !Number.isInteger(ply) || ply < 1 || !question) return bad("Missing username, id, ply or question");
  const [game, analysis] = await Promise.all([loadGame(username, id), loadAnalysis(username, id)]);
  if (!game || !analysis) return bad("Review the game first", 409);
  if (!game.plies[ply - 1] || !analysis.plies[ply - 1]) return bad("No such move", 404);
  const history: Turn[] = Array.isArray(body.history)
    ? body.history.filter((t: unknown): t is Turn => !!t && typeof (t as Turn).q === "string" && typeof (t as Turn).a === "string")
      .slice(-3).map((t: Turn) => ({ q: t.q.slice(0, 400), a: t.a.slice(0, 800) }))
    : [];
  // Streamed: Stockfish's verdicts first ({type:"checked"}), then the coach's answer ({type:"answer"}).
  const useAI = body.ai !== false;
  // A first question (no conversation before it) answered by the AI is saved: asking again is instant.
  const key = !history.length && useAI ? askKey(id, ply, analysis.createdAt, question) : null;
  const cache = key ? await loadAskCache<CoachAnswer>(username) : {};
  const hit = key ? cache[key] : undefined;
  return ndjsonStream(async (send) => {
    if (hit) {
      send({ type: "checked", checked: hit.checked, illegal: hit.illegal });
      return send({ type: "answer", answer: { ...hit, cached: true } });
    }
    const answer = await askCoach(game, analysis, ply, question, history, useAI, (c) => send({ type: "checked", ...c }));
    send({ type: "answer", answer });
    if (key && answer.source !== "rules") {
      const fresh = await loadAskCache<CoachAnswer>(username);
      fresh[key] = answer;
      const keys = Object.keys(fresh);
      for (const k of keys.slice(0, Math.max(0, keys.length - MAX_CACHED))) delete fresh[k]; // oldest first
      await saveAskCache(username, fresh);
    }
  });
}

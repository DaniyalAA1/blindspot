import { explain, aiStatus } from "@/lib/explain";
import { moveFacts } from "@/lib/facts";
import { bad, cleanUsername } from "@/lib/http";
import { parseTimeControl } from "@/lib/pgn";
import { loadAnalysis, loadExplanation, loadGame, loadProfile, saveExplanation } from "@/lib/store";

// Explain one move: engine lines + verified facts -> coach explanation (Claude or rules).
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const username = cleanUsername(body.username);
  const id = typeof body.id === "string" ? body.id : null;
  const ply = Number(body.ply);
  const useAI = body.ai !== false;
  if (!username || !id || !Number.isInteger(ply)) return bad("Missing username, id or ply");
  const [game, analysis, profile] = await Promise.all([loadGame(username, id), loadAnalysis(username, id), loadProfile(username)]);
  if (!game || !analysis) return bad("Analyze the game first", 409);
  const a = analysis.plies[ply - 1];
  if (!a) return bad("No such move", 404);

  const facts = moveFacts(game.plies[ply - 1], a, game.plies[ply], parseTimeControl(game.timeControl)?.base ?? null);
  const lines = facts.lines.map((l) => ({ label: l.label, san: l.sanLine, uci: l.uciLine, evalCp: l.evalCp, mate: l.mate, notes: l.notes }));

  if (useAI && aiStatus().available) {
    const cached = await loadExplanation(username, id, ply, "claude");
    if (cached) return Response.json({ explanation: cached, lines, aiError: null });
  }
  const { explanation, aiError } = await explain(game, a, facts, profile, { useAI });
  if (explanation.source === "claude") await saveExplanation(username, id, explanation);
  return Response.json({ explanation, lines, aiError });
}

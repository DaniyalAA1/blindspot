import { DEMO } from "@/lib/demo";
import { findChances, MISSED_PUNISH_TAG } from "@/lib/chances";
import { explain, aiStatus } from "@/lib/explain";
import { moveFacts } from "@/lib/facts";
import { bad, cleanUsername } from "@/lib/http";
import { parseTimeControl } from "@/lib/pgn";
import { getProfile } from "@/lib/profile";
import { loadAnalysis, loadExplanation, loadGame, saveExplanation } from "@/lib/store";

// Explain one move: engine lines + verified facts -> coach explanation (free AI or rules).
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const username = cleanUsername(body.username);
  const id = typeof body.id === "string" ? body.id : null;
  const ply = Number(body.ply);
  const useAI = body.ai !== false;
  if (!username || !id || !Number.isInteger(ply)) return bad("Missing username, id or ply");
  const [game, analysis, profile] = await Promise.all([loadGame(username, id), loadAnalysis(username, id), getProfile(username)]);
  if (!game || !analysis) return bad("Analyze the game first", 409);
  const a = analysis.plies[ply - 1];
  if (!a) return bad("No such move", 404);

  // History should mean *other* games: remove this game's own mistakes from the counts.
  let history = profile;
  if (profile) {
    const tags = { ...profile.mistakeTags };
    for (const m of analysis.moments ?? []) for (const t of m.tags) tags[t] = Math.max(0, (tags[t] ?? 0) - 1);
    history = { ...profile, mistakeTags: tags, reviewedGames: Math.max(0, profile.reviewedGames - 1) };
  }

  const facts = moveFacts(game.plies[ply - 1], a, game.plies[ply], parseTimeControl(game.timeControl)?.base ?? null);
  const chance = findChances(analysis.plies, game.userColor).find((c) => c.replyPly === ply && !c.punished);
  if (chance) {
    facts.opponentGift = { san: chance.oppSan, winChanceGiven: chance.gift };
    if (!facts.tags.includes(MISSED_PUNISH_TAG)) facts.tags.push(MISSED_PUNISH_TAG);
  }
  const lines = facts.lines.map((l) => ({ label: l.label, san: l.sanLine, uci: l.uciLine, evalCp: l.evalCp, mate: l.mate, notes: l.notes }));

  if (useAI) {
    // The demo calls no AI but serves explanations an AI wrote when the demo data was built.
    for (const provider of DEMO ? (["gemini", "ollama", "claude"] as const) : aiStatus().providers) {
      const cached = await loadExplanation(username, id, ply, provider);
      if (cached) return Response.json({ explanation: cached, lines, aiError: null });
    }
  }
  const { explanation, aiError } = await explain(game, a, facts, history, { useAI });
  if (explanation.source !== "rules") await saveExplanation(username, id, explanation);
  return Response.json({ explanation, lines, aiError });
}

import { Chess } from "chess.js";
import { classify, evalWhiteWin } from "@/lib/analyze";
import { analysePosition } from "@/lib/engine";
import { bad, cleanUsername } from "@/lib/http";
import { loadAnalysis, loadGame, recordPuzzle } from "@/lib/store";

// "Your move first": judge a move the player tries at a key moment, with Stockfish.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const username = cleanUsername(body.username);
  const id = typeof body.id === "string" ? body.id : null;
  const ply = Number(body.ply);
  const uci = typeof body.uci === "string" && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(body.uci) ? body.uci : null;
  if (!username || !id || !Number.isInteger(ply) || ply < 1 || !uci) return bad("Missing username, id, ply or uci");

  const [game, analysis] = await Promise.all([loadGame(username, id), loadAnalysis(username, id)]);
  const a = analysis?.plies[ply - 1];
  const gp = game?.plies[ply - 1];
  if (!game || !a || !gp) return bad("Game or analysis not found", 404);

  const chess = new Chess(gp.fenBefore);
  let san: string;
  try {
    san = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch {
    return bad("Illegal move");
  }
  const mover = gp.color;
  const before = evalWhiteWin(a.evalBefore);
  const after = await analysePosition(chess.fen(), 14, 1);
  const forMover = (w: number) => (mover === "w" ? w : 100 - w);
  const winLoss = Math.max(0, forMover(before) - forMover(evalWhiteWin(after)));
  const isBest = uci === a.bestUci;
  const classification = classify(winLoss, isBest, 2);
  const reply = after.lines[0];
  const solved = isBest || winLoss < 5;
  // Only the first try in a sitting counts for spaced repetition; retries are practice.
  const puzzle = body.first === false ? null : await recordPuzzle(username, id, ply, solved);
  return Response.json({
    puzzle,
    san,
    uci,
    isBest,
    isPlayed: uci === a.uci,
    winLoss: Math.round(winLoss * 10) / 10,
    classification,
    reply: reply ? { san: reply.san[0] ?? null, uci: reply.uci[0] ?? null } : null,
  });
}

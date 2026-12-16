import { Chess } from "chess.js";
import { bad, cleanUsername } from "@/lib/http";
import { judgeMove } from "@/lib/openingScan";
import { recordPuzzle } from "@/lib/store";

// Drill: Stockfish judges a move the player tries in one of their opening positions.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const username = cleanUsername(body.username);
  const fen = typeof body.fen === "string" ? body.fen : null;
  const uci = typeof body.uci === "string" && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(body.uci) ? body.uci : null;
  if (!username || !fen || !uci) return bad("Missing username, fen or uci");
  try {
    new Chess(fen);
  } catch {
    return bad("Invalid position");
  }
  const verdict = await judgeMove(username, fen, uci);
  if (!verdict) return bad("Illegal move");
  // Leak drills feed the same spaced repetition as the blindspot trainer.
  const leak = typeof body.leak === "string" && /^(op|tm)-[a-z0-9-]{1,80}$/.test(body.leak) ? body.leak : null;
  const puzzle = leak && body.first !== false ? await recordPuzzle(username, leak, 0, verdict.isBest || verdict.winLoss < 5) : null;
  return Response.json({ ...verdict, puzzle });
}

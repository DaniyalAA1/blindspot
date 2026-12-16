import { Chess } from "chess.js";
import { bad, cleanUsername } from "@/lib/http";
import { judgeMove } from "@/lib/openingScan";
import { appendTrainingLog, recordPuzzle } from "@/lib/store";
import type { TrainSource } from "@/lib/training";

// Stockfish judges a training move; the first try feeds spaced repetition and the progress log.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const username = cleanUsername(body.username);
  const id = typeof body.id === "string" ? body.id : "";
  const fen = typeof body.fen === "string" ? body.fen : null;
  const uci = typeof body.uci === "string" && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(body.uci) ? body.uci : null;
  const moment = /^m:([A-Za-z0-9_-]{1,60}):(\d{1,4})$/.exec(id);
  const keyed = /^(op|tm)-[a-z0-9-]{1,80}$/.test(id);
  if (!username || !fen || !uci || (!moment && !keyed)) return bad("Missing username, id, fen or uci");
  try {
    new Chess(fen);
  } catch {
    return bad("Invalid position");
  }
  const verdict = await judgeMove(username, fen, uci);
  if (!verdict) return bad("Illegal move");
  const solved = verdict.isBest || verdict.winLoss < 5;
  let puzzle = null;
  if (body.first !== false) {
    puzzle = moment ? await recordPuzzle(username, moment[1], Number(moment[2]), solved) : await recordPuzzle(username, id, 0, solved);
    const source: TrainSource = moment ? "blindspot" : id.startsWith("op-") ? "opening" : "clock";
    const secs = Number(body.secs);
    await appendTrainingLog(username, { t: Date.now(), source, id, solved, secs: Number.isFinite(secs) && secs >= 0 ? Math.round(secs * 10) / 10 : null });
  }
  return Response.json({ ...verdict, solved, puzzle });
}

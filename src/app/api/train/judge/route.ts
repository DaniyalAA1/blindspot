import { Chess } from "chess.js";
import { bad, cleanUsername } from "@/lib/http";
import { CLOCK_REPORT_VERSION, type ClockReport } from "@/lib/clock";
import { judgeMove } from "@/lib/openingScan";
import { appendTrainingLog, loadClockReport, recordPuzzle } from "@/lib/store";
import { quietPuzzleId } from "@/lib/trainPools";
import type { TrainSource } from "@/lib/training";

// Stockfish judges a training move; the first try feeds spaced repetition and the progress log.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const username = cleanUsername(body.username);
  const id = typeof body.id === "string" ? body.id : "";
  const fen = typeof body.fen === "string" ? body.fen : null;
  const uci = typeof body.uci === "string" && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(body.uci) ? body.uci : null;
  const moment = /^m:([A-Za-z0-9_-]{1,60}):(\d{1,4})$/.exec(id);
  const keyed = /^(op|tm|qp)-[a-z0-9-]{1,80}$/.test(id);
  if (!username || !fen || !uci || (!moment && !keyed)) return bad("Missing username, id, fen or uci");
  try {
    new Chess(fen);
  } catch {
    return bad("Invalid position");
  }
  // "Pick a plan" answers are judged against the same Stockfish lines the choices came from.
  const verdict = id.startsWith("qp-") ? await quietVerdict(username, id, uci) ?? await judgeMove(username, fen, uci) : await judgeMove(username, fen, uci);
  if (!verdict) return bad("Illegal move");
  const solved = verdict.isBest || verdict.winLoss < 5;
  let puzzle = null;
  if (body.first !== false) {
    puzzle = moment ? await recordPuzzle(username, moment[1], Number(moment[2]), solved) : await recordPuzzle(username, id, 0, solved);
    const source: TrainSource = moment ? "blindspot" : id.startsWith("op-") ? "opening" : id.startsWith("qp-") ? "quiet" : "clock";
    const secs = Number(body.secs);
    await appendTrainingLog(username, { t: Date.now(), source, id, solved, secs: Number.isFinite(secs) && secs >= 0 ? Math.round(secs * 10) / 10 : null });
  }
  return Response.json({ ...verdict, solved, puzzle });
}

async function quietVerdict(username: string, id: string, uci: string) {
  const report = await loadClockReport<ClockReport>(username);
  if (report?.version !== CLOCK_REPORT_VERSION) return null;
  const m = report.quietMisses.find((q) => quietPuzzleId(q) === id);
  if (!m) return null;
  const line = m.lines.find((l) => l.uci === uci) ?? (m.uci === uci ? { san: m.san, uci, winLoss: m.winLoss } : null);
  if (!line) return null;
  const best = m.lines[0];
  return { san: line.san, uci, isBest: uci === best.uci, winLoss: line.winLoss, bestSan: best.san, bestUci: best.uci, bestLine: m.bestLine };
}

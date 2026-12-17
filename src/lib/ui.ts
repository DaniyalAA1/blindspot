// Client-safe helpers shared by UI components.
import { Chess, type Square } from "chess.js";
import { findTactics, type Tactic } from "./facts";
import type { Classification, PositionEval } from "./types";

export const CLASS_STYLE: Record<Classification, { color: string; label: string; symbol: string }> = {
  best: { color: "#22c55e", label: "Best", symbol: "★" },
  excellent: { color: "#4ade80", label: "Excellent", symbol: "!" },
  good: { color: "#94a3b8", label: "Good", symbol: "✓" },
  book: { color: "#a16207", label: "Book", symbol: "📖" },
  forced: { color: "#64748b", label: "Forced", symbol: "□" },
  inaccuracy: { color: "#eab308", label: "Inaccuracy", symbol: "?!" },
  mistake: { color: "#f97316", label: "Mistake", symbol: "?" },
  blunder: { color: "#ef4444", label: "Blunder", symbol: "??" },
};

export const ARROW_COLOR: Record<string, string> = {
  green: "rgba(22, 163, 74, 0.85)",
  red: "rgba(220, 38, 38, 0.85)",
  blue: "rgba(37, 99, 235, 0.85)",
  yellow: "rgba(234, 179, 8, 0.9)",
};

export function playUci(fen: string, uci: string[]): { fen: string; last: { from: string; to: string } | null; lastSan: string | null } {
  const chess = new Chess(fen);
  let last: { from: string; to: string } | null = null;
  let lastSan: string | null = null;
  for (const m of uci) {
    try {
      lastSan = chess.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }).san;
      last = { from: m.slice(0, 2), to: m.slice(2, 4) };
    } catch {
      break;
    }
  }
  return { fen: chess.fen(), last, lastSan };
}

/** Tactics created by the last move shown on the board (for drawing pins, skewers, forks). */
export function tacticsShown(fen: string, last: { from: string; to: string } | null, lastSan: string | null): Tactic[] {
  if (!last || !lastSan) return [];
  try {
    return findTactics(new Chess(fen), lastSan, last.to as Square);
  } catch {
    return [];
  }
}

/** White win% for an eval (same curve the server uses). */
export function whiteWin(e: PositionEval | undefined): number {
  const l = e?.lines[0];
  if (!l) return 50;
  if (l.mate !== null) return l.mate > 0 ? 100 : l.mate < 0 ? 0 : 50;
  const c = Math.max(-1000, Math.min(1000, l.cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

export function evalLabel(e: PositionEval | undefined): string {
  const l = e?.lines[0];
  if (!l) return "0.0";
  if (l.mate !== null) return `M${Math.abs(l.mate)}`;
  const v = (l.cp ?? 0) / 100;
  return (v > 0 ? "+" : "") + v.toFixed(1);
}

export function fmtClock(s: number | null): string {
  if (s === null) return "";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
}

export async function readNdjson(res: Response, onMsg: (m: Record<string, unknown>) => void) {
  if (!res.body) return;
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const l of lines) if (l.trim()) onMsg(JSON.parse(l));
  }
}

export const TAG_LABEL: Record<string, string> = {
  "hung-piece": "Hung a piece",
  "missed-tactic": "Missed a tactic",
  "missed-punish": "Let a mistake go",
  "allowed-tactic": "Allowed a tactic",
  "missed-mate": "Missed mate",
  "allowed-mate": "Allowed mate",
  "premature-trade": "Snap trade",
  "king-safety": "King safety",
  "pawn-structure": "Pawn structure",
  "center-control": "Center control",
  "passive-pieces": "Passive pieces",
  development: "Development",
  "dark-square-weakness": "Dark-square weakness",
  "light-square-weakness": "Light-square weakness",
  rushed: "Moved too fast",
  overthinking: "Overthinking",
  "time-trouble": "Time trouble",
  positional: "Positional",
};

/** What each mistake pattern means, in one line, for the trainer. */
export const TAG_HINT: Record<string, string> = {
  "hung-piece": "A piece was left where it could simply be taken.",
  "missed-tactic": "There was a tactic that won material, and it went unplayed.",
  "missed-punish": "Your opponent had just made a mistake, and your reply let them off the hook.",
  "allowed-tactic": "Your move let the opponent win material with a forcing sequence.",
  "missed-mate": "You had a forced checkmate.",
  "allowed-mate": "Your move allowed a forced checkmate.",
  "premature-trade": "A trade that gave away your better pieces or your initiative.",
  "king-safety": "Your king's shelter got weaker than it needed to be.",
  "pawn-structure": "Your move left isolated, doubled or backward pawns.",
  "center-control": "The better move fought harder for the center.",
  "passive-pieces": "The better move kept your pieces active; yours got stuck.",
  development: "Pieces were left at home while you made other moves.",
  "dark-square-weakness": "Holes on the dark squares, with no dark bishop to guard them.",
  "light-square-weakness": "Holes on the light squares, with no light bishop to guard them.",
  rushed: "Moved very fast in a position that needed a second look.",
  overthinking: "Spent a big chunk of your clock and still went wrong.",
  "time-trouble": "Low on the clock, and the position paid for it.",
  positional: "A quieter, long-term mistake: plans and placement.",
};

export interface PuzzleInfo { attempts: number; solved: number; streak: number; lastSeen: number; due: number }

/** Next trainer puzzle: missed ones that are due first, then new ones (most costly first), then the rest that are due. */
export function pickNextPuzzle<T extends { gameId: string; ply: number; winLoss: number; puzzle: PuzzleInfo | null }>(
  moments: T[], exclude?: string, now = Date.now(),
): T | null {
  const key = (m: T) => `${m.gameId}:${m.ply}`;
  const pool = moments.filter((m) => key(m) !== exclude);
  const missed = pool.filter((m) => m.puzzle && m.puzzle.streak === 0 && m.puzzle.due <= now);
  if (missed.length) return missed.sort((a, b) => a.puzzle!.due - b.puzzle!.due)[0];
  const fresh = pool.filter((m) => !m.puzzle);
  if (fresh.length) return fresh.sort((a, b) => b.winLoss - a.winLoss)[0];
  const due = pool.filter((m) => m.puzzle && m.puzzle.due <= now);
  return due.sort((a, b) => a.puzzle!.due - b.puzzle!.due)[0] ?? null;
}

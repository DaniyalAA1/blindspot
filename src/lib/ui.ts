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

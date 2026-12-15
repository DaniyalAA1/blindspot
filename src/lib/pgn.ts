import { Chess } from "chess.js";
import type { Color, Game, Ply } from "./types";

export function parseHeaders(pgn: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const m of pgn.matchAll(/^\[(\w+)\s+"([^"]*)"\]/gm)) headers[m[1]] = m[2];
  return headers;
}

function clockToSeconds(s: string): number {
  const parts = s.split(":").map(Number);
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/** Base seconds and increment from a chess.com TimeControl like "300+2" or "180". */
export function parseTimeControl(tc: string): { base: number; inc: number } | null {
  if (!tc || tc.includes("/")) return null; // daily games: "1/86400"
  const [base, inc] = tc.split("+").map(Number);
  if (!Number.isFinite(base)) return null;
  return { base, inc: Number.isFinite(inc) ? inc : 0 };
}

/** "https://www.chess.com/openings/Vienna-Game-Max-Lange-Defense-3.Bc4" -> "Vienna Game Max Lange Defense" */
export function openingFromEcoUrl(url: string | undefined): string {
  if (!url) return "Unknown opening";
  const slug = decodeURIComponent(url.split("/").pop() ?? "")
    .replace(/-?(\.\.\.)?\d+\..*$/, "") // drop the move sequence, e.g. "-3.Bc4" or "...5.O-O-d6"
    .replace(/\./g, "");
  return slug.split("-").filter(Boolean).join(" ") || "Unknown opening";
}

const FAMILY_END = new Set(["Opening", "Game", "Defense", "Gambit", "Attack", "System"]);

/** "Vienna Game Vienna Gambit Main Line" -> "Vienna Game"; "Sicilian Defense Najdorf" -> "Sicilian Defense" */
export function openingFamily(name: string): string {
  const words = name.split(" ");
  const end = words.findIndex((w) => FAMILY_END.has(w));
  return end >= 0 ? words.slice(0, end + 1).join(" ") : words.slice(0, 2).join(" ");
}

/** Turn a PGN into plies with FENs and clock data. */
export function pliesFromPgn(pgn: string): Ply[] {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const history = chess.history({ verbose: true });
  const headers = parseHeaders(pgn);
  const tc = parseTimeControl(headers.TimeControl ?? "");

  // Clocks appear in move order, one per ply, as {[%clk 0:02:59.9]}.
  const movetext = pgn.replace(/^\[.*\]\s*$/gm, "");
  const clocks = [...movetext.matchAll(/%clk\s+([\d:.]+)/g)].map((m) => clockToSeconds(m[1]));
  const hasClocks = clocks.length >= history.length;

  const last: Record<Color, number | null> = { w: tc?.base ?? null, b: tc?.base ?? null };
  return history.map((mv, i) => {
    const color = mv.color as Color;
    const clockAfter = hasClocks ? clocks[i] : null;
    let timeSpent: number | null = null;
    const prev = last[color];
    if (clockAfter !== null && prev !== null) {
      timeSpent = Math.max(0, Math.round((prev + (tc?.inc ?? 0) - clockAfter) * 10) / 10);
    }
    last[color] = clockAfter;
    return {
      ply: i + 1,
      moveNumber: Math.floor(i / 2) + 1,
      color,
      san: mv.san,
      uci: mv.from + mv.to + (mv.promotion ?? ""),
      fenBefore: mv.before,
      fenAfter: mv.after,
      clockAfter,
      timeSpent,
    };
  });
}

export function resultFor(game: Pick<Game, "white" | "black">, color: Color | null): Game["userResult"] {
  if (!color) return null;
  const r = (color === "w" ? game.white : game.black).result;
  if (r === "win") return "win";
  if (["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"].includes(r)) return "draw";
  return "loss";
}

/** Build a Game from a bare PGN (for pasted games / samples). */
export function gameFromPgn(pgn: string, username?: string): Game {
  const h = parseHeaders(pgn);
  const white = { username: h.White ?? "White", rating: Number(h.WhiteElo) || 0, result: "" };
  const black = { username: h.Black ?? "Black", rating: Number(h.BlackElo) || 0, result: "" };
  const res = h.Result ?? "*";
  const term = (h.Termination ?? "").toLowerCase();
  const lossKind = term.includes("time") ? "timeout" : term.includes("resign") ? "resigned" : term.includes("abandon") ? "abandoned" : "checkmated";
  const drawKind = term.includes("repetition") ? "repetition" : term.includes("stalemate") ? "stalemate" : term.includes("insufficient") ? "insufficient" : "agreed";
  white.result = res === "1-0" ? "win" : res === "0-1" ? lossKind : res === "1/2-1/2" ? drawKind : "";
  black.result = res === "0-1" ? "win" : res === "1-0" ? lossKind : res === "1/2-1/2" ? drawKind : "";
  const u = username?.toLowerCase();
  const userColor: Color | null =
    u && white.username.toLowerCase() === u ? "w" : u && black.username.toLowerCase() === u ? "b" : null;
  const id = "pgn-" + hash(pgn);
  const game: Game = {
    id,
    url: h.Link ?? "",
    source: "pgn",
    endTime: Math.floor(Date.now() / 1000),
    timeClass: h.TimeControl ? classifyTime(h.TimeControl) : "unknown",
    timeControl: h.TimeControl ?? "",
    rated: false,
    white,
    black,
    userColor,
    userResult: null,
    opening: h.Opening ?? openingFromEcoUrl(h.ECOUrl),
    eco: h.ECO ?? "",
    pgn,
    plies: pliesFromPgn(pgn),
  };
  game.userResult = resultFor(game, userColor);
  return game;
}

export function classifyTime(tc: string): string {
  const t = parseTimeControl(tc);
  if (!t) return "daily";
  const est = t.base + 40 * t.inc;
  if (est < 180) return "bullet";
  if (est < 600) return "blitz";
  return "rapid";
}

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

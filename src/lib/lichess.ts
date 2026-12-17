// Lichess import: the public game export (no login). https://lichess.org/api#tag/Games/operation/apiGamesUser
// Games come out in the same shape as chess.com games, so reviews, the clock lab, the opening lab and
// lessons work unchanged. Lichess players are stored under "<name>@lichess" (see players.ts).
import { Chess } from "chess.js";
import { pliesFromPgn, resultFor } from "./pgn";
import type { Color, Game } from "./types";

const API = "https://lichess.org/api";
const HEADERS = { "User-Agent": "blindspot-local/0.1 (personal chess review tool)", Accept: "application/x-ndjson" };

interface LichessPlayer { user?: { name: string; id: string }; rating?: number; aiLevel?: number }

export interface LichessGame {
  id: string;
  rated: boolean;
  variant: string; // "standard", "chess960", "fromPosition", ...
  speed: string; // ultraBullet | bullet | blitz | rapid | classical | correspondence
  createdAt: number; // ms
  lastMoveAt: number; // ms
  status: string; // mate | resign | stalemate | timeout | draw | outoftime | cheat | aborted | noStart | ...
  players: { white: LichessPlayer; black: LichessPlayer };
  winner?: "white" | "black";
  opening?: { eco: string; name: string };
  clock?: { initial: number; increment: number };
  daysPerTurn?: number;
  pgn?: string;
}

/** Lichess speeds to Blindspot's time classes (chess.com's names, plus "classical"). */
export const SPEED_CLASS: Record<string, string> = {
  ultraBullet: "bullet", bullet: "bullet", blitz: "blitz", rapid: "rapid", classical: "classical", correspondence: "daily",
};

/** "Queen's Gambit Declined: Exchange Variation, Positional Line" -> "Queens Gambit Declined Exchange Variation Positional Line" (chess.com style). */
export function lichessOpening(name: string | undefined): string {
  if (!name) return "Unknown opening";
  return name.replace(/['’]/g, "").replace(/[:,]/g, " ").replace(/\s+/g, " ").trim() || "Unknown opening";
}

/** How a finished game ended, in chess.com's vocabulary (used for results and "how games end"). */
function results(g: LichessGame, pgn: string): { white: string; black: string } {
  if (g.winner) {
    const lost = g.status === "mate" ? "checkmated" : g.status === "resign" ? "resigned" : g.status === "outoftime" ? "timeout"
      : g.status === "timeout" ? "abandoned" : "lose";
    return g.winner === "white" ? { white: "win", black: lost } : { white: lost, black: "win" };
  }
  // Draws: Lichess says only "draw" for agreement, repetition and the 50-move rule; the final position tells which.
  let kind = g.status === "stalemate" ? "stalemate" : g.status === "outoftime" ? "timevsinsufficient" : "agreed";
  if (g.status === "draw" || g.status === "insufficientMaterialClaim") {
    try {
      const c = new Chess();
      c.loadPgn(pgn);
      kind = c.isInsufficientMaterial() ? "insufficient" : c.isThreefoldRepetition() ? "repetition" : c.isDrawByFiftyMoves() ? "50move" : "agreed";
    } catch { /* keep "agreed" */ }
  }
  return { white: kind, black: kind };
}

/**
 * Lichess ids are case-sensitive ("AbCd1234"), but Blindspot's stored ids are lowercase (file names).
 * Keep them unique: the lowercase id plus a mask of which letters were uppercase ("abcd1234-3").
 */
export function lichessGameId(id: string): string {
  let mask = 0;
  for (let i = 0; i < id.length; i++) if (id[i] !== id[i].toLowerCase()) mask |= 1 << i;
  return `${id.toLowerCase()}-${mask.toString(36)}`;
}

const SKIP_STATUS = new Set(["created", "started", "aborted", "noStart", "unknownFinish", "variantEnd"]);

export function convertLichessGame(g: LichessGame, account: string): Game | null {
  if (g.variant !== "standard" || !g.pgn || SKIP_STATUS.has(g.status)) return null;
  // Games against the Lichess AI are skipped: no human opponent, no meaningful rating.
  if (g.players.white.aiLevel !== undefined || g.players.black.aiLevel !== undefined) return null;
  const u = account.toLowerCase();
  const wName = g.players.white.user?.name ?? "?";
  const bName = g.players.black.user?.name ?? "?";
  const userColor: Color | null = wName.toLowerCase() === u ? "w" : bName.toLowerCase() === u ? "b" : null;
  let plies;
  try {
    plies = pliesFromPgn(g.pgn);
  } catch {
    return null;
  }
  if (!plies.length) return null;
  const r = results(g, g.pgn);
  const timeControl = g.clock ? `${g.clock.initial}+${g.clock.increment}` : g.daysPerTurn ? `1/${g.daysPerTurn * 86_400}` : "-";
  const game: Game = {
    id: lichessGameId(g.id),
    url: `https://lichess.org/${g.id}${userColor === "b" ? "/black" : ""}`,
    source: "lichess",
    endTime: Math.floor((g.lastMoveAt || g.createdAt) / 1000),
    timeClass: SPEED_CLASS[g.speed] ?? g.speed,
    timeControl,
    rated: g.rated,
    white: { username: wName, rating: g.players.white.rating ?? 0, result: r.white },
    black: { username: bName, rating: g.players.black.rating ?? 0, result: r.black },
    userColor,
    userResult: null,
    opening: lichessOpening(g.opening?.name),
    eco: g.opening?.eco ?? "",
    pgn: g.pgn,
    plies,
  };
  game.userResult = resultFor(game, userColor);
  return game;
}

/**
 * Stream a player's games, newest first. `since` (unix seconds) fetches only games after the newest one
 * already stored. Lichess asks clients to wait a minute after a 429, so that becomes a clear error.
 */
export async function fetchLichessGames(
  account: string,
  opts: { since?: number; max?: number; onProgress?: (msg: string) => void } = {},
): Promise<Game[]> {
  const q = new URLSearchParams({ clocks: "true", opening: "true", pgnInJson: "true", moves: "true", tags: "true", evals: "false" });
  if (opts.since) q.set("since", String(opts.since * 1000 + 1));
  if (opts.max) q.set("max", String(opts.max));
  const res = await fetch(`${API}/games/user/${encodeURIComponent(account)}?${q}`, { headers: HEADERS, cache: "no-store" });
  if (res.status === 404) throw new Error("Lichess user not found");
  if (res.status === 429) throw new Error("Lichess is rate-limiting us: wait a minute and sync again");
  if (!res.ok || !res.body) throw new Error(`Lichess ${res.status}`);

  const out: Game[] = [];
  let seen = 0;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const take = (line: string) => {
    if (!line.trim()) return;
    seen++;
    const g = convertLichessGame(JSON.parse(line) as LichessGame, account);
    if (g) out.push(g);
    if (seen % 100 === 0) opts.onProgress?.(`Fetched ${seen} games from Lichess…`);
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    lines.forEach(take);
  }
  take(buf);
  opts.onProgress?.(`Fetched ${seen} games from Lichess`);
  return out;
}

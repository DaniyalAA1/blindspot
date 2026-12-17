// chess.com Published-Data API: public, no auth. https://www.chess.com/news/view/published-data-api
import type { Color, Game } from "./types";
import { openingFromEcoUrl, parseHeaders, pliesFromPgn, resultFor } from "./pgn";

const API = "https://api.chess.com/pub";
const HEADERS = { "User-Agent": "blindspot-local/0.1 (personal chess review tool)" };

interface ChessComGame {
  url: string;
  pgn?: string;
  time_control: string;
  end_time: number;
  rated: boolean;
  time_class: string;
  rules: string;
  eco?: string;
  white: { username: string; rating: number; result: string };
  black: { username: string; rating: number; result: string };
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: HEADERS, cache: "no-store" });
  if (res.status === 404) throw new Error("chess.com user not found");
  if (!res.ok) throw new Error(`chess.com ${res.status} for ${url}`);
  return (await res.json()) as T;
}

export async function listArchives(username: string): Promise<string[]> {
  const data = await getJson<{ archives: string[] }>(`${API}/player/${encodeURIComponent(username.toLowerCase())}/games/archives`);
  return data.archives ?? [];
}

// Ratings or results can be missing on old or unusual games; keep the shape the app expects.
const player = (p: Partial<ChessComGame["white"]> | undefined) => ({
  username: p?.username ?? "?", rating: Number.isFinite(p?.rating) ? (p!.rating as number) : 0, result: p?.result ?? "",
});

export function convertGame(g: ChessComGame, username: string): Game | null {
  if (g.rules !== "chess" || !g.pgn) return null;
  const u = username.toLowerCase();
  const userColor: Color | null =
    g.white?.username?.toLowerCase() === u ? "w" : g.black?.username?.toLowerCase() === u ? "b" : null;
  const headers = parseHeaders(g.pgn);
  let plies;
  try {
    plies = pliesFromPgn(g.pgn);
  } catch {
    return null; // malformed PGN; skip rather than fail the import
  }
  if (plies.length === 0) return null;
  const game: Game = {
    id: g.url.split("/").pop() ?? String(g.end_time),
    url: g.url,
    source: "chesscom",
    endTime: g.end_time,
    timeClass: g.time_class,
    timeControl: g.time_control,
    rated: g.rated,
    white: player(g.white),
    black: player(g.black),
    userColor,
    userResult: null,
    opening: openingFromEcoUrl(g.eco ?? headers.ECOUrl),
    eco: headers.ECO ?? "",
    pgn: g.pgn,
    plies,
  };
  game.userResult = resultFor(game, userColor);
  return game;
}

/**
 * Fetch games month by month, newest first. `knownIds` lets a re-import stop early:
 * archives older than the newest month we already have are not refetched.
 */
export async function fetchGames(
  username: string,
  opts: { maxMonths?: number; knownIds?: Set<string>; onProgress?: (msg: string) => void } = {},
): Promise<Game[]> {
  const archives = (await listArchives(username)).reverse();
  const limit = opts.maxMonths ?? archives.length;
  const out: Game[] = [];
  for (const [i, url] of archives.slice(0, limit).entries()) {
    opts.onProgress?.(`Fetching ${url.split("/").slice(-2).join("-")} (${i + 1}/${Math.min(limit, archives.length)})`);
    const data = await getJson<{ games: ChessComGame[] }>(url);
    let sawKnown = false;
    for (const g of data.games ?? []) {
      const game = convertGame(g, username);
      if (!game) continue;
      if (opts.knownIds?.has(game.id)) sawKnown = true;
      out.push(game);
    }
    // Once a whole month overlaps with what we have, older months are already stored.
    if (sawKnown && i > 0) break;
  }
  return out;
}

// Local JSON storage under ./data (git-ignored). Simple on purpose: one player,
// a few thousand games. Swap for SQLite/Postgres when Blindspot goes multi-user.
import fs from "node:fs/promises";
import path from "node:path";
import { openingFromEcoUrl, parseHeaders } from "./pgn";
import type { Explanation, Game, GameAnalysis, PlayerProfile } from "./types";

const ROOT = path.join(process.cwd(), "data");

function safe(name: string): string {
  const s = name.toLowerCase().replace(/[^a-z0-9_-]/g, "");
  if (!s) throw new Error("invalid name");
  return s;
}

const userDir = (u: string) => path.join(ROOT, safe(u));

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

async function writeJson(file: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(data));
  await fs.rename(tmp, file);
}

export async function loadGames(username: string): Promise<Game[]> {
  const games = (await readJson<Game[]>(path.join(userDir(username), "games.json"))) ?? [];
  // Re-derive opening names so stored games benefit from parser fixes without a re-import.
  for (const g of games) {
    const ecoUrl = g.source === "chesscom" ? parseHeaders(g.pgn).ECOUrl : undefined;
    if (ecoUrl) g.opening = openingFromEcoUrl(ecoUrl);
  }
  return games;
}

export async function saveGames(username: string, games: Game[]): Promise<void> {
  games.sort((a, b) => b.endTime - a.endTime);
  await writeJson(path.join(userDir(username), "games.json"), games);
}

export async function loadGame(username: string, id: string): Promise<Game | null> {
  return (await loadGames(username)).find((g) => g.id === id) ?? null;
}

export async function loadAnalysis(username: string, id: string): Promise<GameAnalysis | null> {
  return readJson<GameAnalysis>(path.join(userDir(username), "analysis", safe(id) + ".json"));
}

export async function saveAnalysis(username: string, a: GameAnalysis): Promise<void> {
  await writeJson(path.join(userDir(username), "analysis", safe(a.gameId) + ".json"), a);
}

export async function listAnalyzedIds(username: string): Promise<string[]> {
  try {
    const files = await fs.readdir(path.join(userDir(username), "analysis"));
    return files.filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
  } catch {
    return [];
  }
}

export async function loadExplanation(username: string, id: string, ply: number, source: string): Promise<Explanation | null> {
  return readJson<Explanation>(path.join(userDir(username), "explanations", `${safe(id)}-${ply}-${source}.json`));
}

export async function saveExplanation(username: string, id: string, e: Explanation): Promise<void> {
  await writeJson(path.join(userDir(username), "explanations", `${safe(id)}-${e.ply}-${e.source}.json`), e);
}

export async function loadProfile(username: string): Promise<PlayerProfile | null> {
  return readJson<PlayerProfile>(path.join(userDir(username), "profile.json"));
}

export async function saveProfile(username: string, p: PlayerProfile): Promise<void> {
  await writeJson(path.join(userDir(username), "profile.json"), p);
}

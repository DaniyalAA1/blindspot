// Local JSON storage under ./data (git-ignored). Simple on purpose: one player,
// a few thousand games. Swap for SQLite/Postgres when Blindspot goes multi-user.
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DEMO } from "./demo";
import { openingFromEcoUrl, parseHeaders } from "./pgn";
import type { Explanation, Game, GameAnalysis, PlayerProfile, PositionEval } from "./types";

// NEXT_PUBLIC_BLINDSPOT_DEMO=1 serves the bundled, pre-analysed demo-data/ folder read-only (the public demo).
// BLINDSPOT_DATA_DIR points storage elsewhere (scripts/build-demo.mts writes demo-data/ with it).
const ROOT = process.env.BLINDSPOT_DATA_DIR
  ? path.resolve(process.env.BLINDSPOT_DATA_DIR)
  : path.join(process.cwd(), DEMO ? "demo-data" : "data");
// In the demo the bundled files are never changed: saves (puzzle progress, caches) go to a temp
// overlay that is read first. It is per server instance and is lost on restart, which is fine for a demo.
const OVERLAY = DEMO ? path.join(os.tmpdir(), "blindspot-demo") : null;
const overlayOf = (file: string) => path.join(OVERLAY!, path.relative(ROOT, file));

// Folder name for a player key: chess.com "name" or Lichess "name@lichess" (players.ts). The suffix is
// kept as-is so a Lichess account can never share a folder with a chess.com one.
export function safe(name: string): string {
  const lower = name.toLowerCase();
  const lichess = lower.endsWith("@lichess");
  const s = (lichess ? lower.slice(0, -"@lichess".length) : lower).replace(/[^a-z0-9_-]/g, "");
  if (!s) throw new Error("invalid name");
  return lichess ? `${s}@lichess` : s;
}

const userDir = (u: string) => path.join(ROOT, safe(u));

async function readJson<T>(file: string): Promise<T | null> {
  if (OVERLAY) {
    try {
      return JSON.parse(await fs.readFile(overlayOf(file), "utf8")) as T;
    } catch { /* not saved in this instance: read the bundled file */ }
  }
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

async function writeJson(file: string, data: unknown): Promise<void> {
  if (OVERLAY) file = overlayOf(file);
  await fs.mkdir(path.dirname(file), { recursive: true });
  // A unique temp name: two jobs saving the same file at once must not rename each other's temp file.
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data));
  await fs.rename(tmp, file);
}

// games.json can be ~100 MB for a few thousand games: parse it once and reuse it until the
// file changes. Kept on globalThis so dev hot-reloads don't drop it.
const gamesCache: Map<string, { mtimeMs: number; games: Game[]; byId: Map<string, Game> }> =
  ((globalThis as { __blindspotGames?: Map<string, { mtimeMs: number; games: Game[]; byId: Map<string, Game> }> }).__blindspotGames ??= new Map());

async function cachedGames(username: string) {
  const file = path.join(userDir(username), "games.json");
  let mtimeMs: number;
  try {
    mtimeMs = (await fs.stat(file)).mtimeMs;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { games: [] as Game[], byId: new Map<string, Game>() };
    throw e;
  }
  const hit = gamesCache.get(safe(username));
  if (hit && hit.mtimeMs === mtimeMs) return hit;
  const games = (await readJson<Game[]>(file)) ?? [];
  // Re-derive opening names so stored games benefit from parser fixes without a re-import.
  for (const g of games) {
    const ecoUrl = g.source === "chesscom" ? parseHeaders(g.pgn).ECOUrl : undefined;
    if (ecoUrl) g.opening = openingFromEcoUrl(ecoUrl);
  }
  const entry = { mtimeMs, games, byId: new Map(games.map((g) => [g.id, g])) };
  gamesCache.set(safe(username), entry);
  return entry;
}

/** All stored games. Treat the result as read-only: it is shared across requests. */
export async function loadGames(username: string): Promise<Game[]> {
  return (await cachedGames(username)).games;
}
/** id -> game, one games.json check for a whole batch of lookups. Read-only, shared across requests. */
export async function loadGameMap(username: string): Promise<Map<string, Game>> {
  return (await cachedGames(username)).byId;
}
export async function loadGame(username: string, id: string): Promise<Game | null> {
  return (await cachedGames(username)).byId.get(id) ?? null;
}
export async function saveGames(username: string, games: Game[]): Promise<void> {
  games.sort((a, b) => b.endTime - a.endTime);
  await writeJson(path.join(userDir(username), "games.json"), games);
}

export async function loadAnalysis(username: string, id: string): Promise<GameAnalysis | null> {
  return readJson<GameAnalysis>(path.join(userDir(username), "analysis", safe(id) + ".json"));
}

// Reviews written by this process since the review index last looked (see reviewIndex.ts): lets it skip
// statting every review file on each request while the history review writes one every few seconds.
const analysisWrites: Map<string, Set<string>> =
  ((globalThis as { __blindspotAnalysisWrites?: Map<string, Set<string>> }).__blindspotAnalysisWrites ??= new Map());

export async function saveAnalysis(username: string, a: GameAnalysis): Promise<void> {
  await writeJson(path.join(userDir(username), "analysis", safe(a.gameId) + ".json"), a);
  const k = safe(username);
  (analysisWrites.get(k) ?? analysisWrites.set(k, new Set()).get(k)!).add(safe(a.gameId));
}

/** Game ids whose review this process saved since the last call (and clears the list). */
export function takeAnalysisWrites(username: string): string[] {
  const k = safe(username);
  const ids = [...(analysisWrites.get(k) ?? [])];
  analysisWrites.delete(k);
  return ids;
}

/** mtimes of just these reviews (missing files are left out). */
export async function analysisTimesOf(username: string, ids: string[]): Promise<Map<string, number>> {
  const dir = path.join(userDir(username), "analysis");
  const out = new Map<string, number>();
  await Promise.all(ids.map(async (id) => {
    try {
      out.set(id, (await fs.stat(path.join(dir, safe(id) + ".json"))).mtimeMs);
    } catch { /* not there */ }
  }));
  return out;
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

/** Players with local data, for quick links on the home page. */
export async function listPlayers(): Promise<{ username: string; reviewed: number }[]> {
  let dirs: string[] = [];
  try {
    dirs = await fs.readdir(ROOT);
  } catch {
    return [];
  }
  const out = [];
  for (const d of dirs) {
    if (!/^[a-z0-9_-]+(@lichess)?$/.test(d)) continue;
    try {
      await fs.access(path.join(ROOT, d, "games.json"));
    } catch {
      continue;
    }
    out.push({ username: d, reviewed: (await listAnalyzedIds(d)).length });
  }
  return out.sort((a, b) => b.reviewed - a.reviewed);
}

// ---- Puzzle memory (spaced repetition for "your move first") ----
export interface PuzzleRecord {
  attempts: number;
  solved: number;
  streak: number; // consecutive solves
  lastSeen: number; // ms
  due: number; // ms: when to show it again
}
const DAY = 86_400_000;
const INTERVALS = [1, 3, 7, 21, 60].map((d) => d * DAY);

export async function loadPuzzles(username: string): Promise<Record<string, PuzzleRecord>> {
  return (await readJson<Record<string, PuzzleRecord>>(path.join(userDir(username), "puzzles.json"))) ?? {};
}

/** Record a try at a position. A miss makes it due again now; each solve pushes it further out. */
export async function recordPuzzle(username: string, gameId: string, ply: number, solved: boolean): Promise<PuzzleRecord> {
  const all = await loadPuzzles(username);
  const key = `${gameId}:${ply}`;
  const now = Date.now();
  const prev = all[key] ?? { attempts: 0, solved: 0, streak: 0, lastSeen: 0, due: 0 };
  const streak = solved ? prev.streak + 1 : 0;
  const rec: PuzzleRecord = {
    attempts: prev.attempts + 1,
    solved: prev.solved + (solved ? 1 : 0),
    streak,
    lastSeen: now,
    due: solved ? now + INTERVALS[Math.min(streak - 1, INTERVALS.length - 1)] : now,
  };
  all[key] = rec;
  await writeJson(path.join(userDir(username), "puzzles.json"), all);
  return rec;
}

// ---- Opening lab ----
// Engine evaluations of repertoire positions, keyed by position + depth + lines, so re-scans are instant.
export async function loadPositionCache(username: string): Promise<Record<string, PositionEval>> {
  return (await readJson<Record<string, PositionEval>>(path.join(userDir(username), "positions.json"))) ?? {};
}
export async function savePositionCache(username: string, cache: Record<string, PositionEval>): Promise<void> {
  await writeJson(path.join(userDir(username), "positions.json"), cache);
}

const reportFile = (u: string, color: string, family: string) =>
  path.join(userDir(u), "openings", `${color === "w" ? "w" : "b"}-${family.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "x"}.json`);
export async function loadOpeningReport<T>(username: string, color: string, family: string): Promise<T | null> {
  return readJson<T>(reportFile(username, color, family));
}
export async function saveOpeningReport(username: string, color: string, family: string, report: unknown): Promise<void> {
  await writeJson(reportFile(username, color, family), report);
}
export async function listOpeningReports<T>(username: string): Promise<T[]> {
  try {
    const dir = path.join(userDir(username), "openings");
    const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json"));
    return (await Promise.all(files.map((f) => readJson<T>(path.join(dir, f))))).filter((x): x is Awaited<T> => !!x) as T[];
  } catch {
    return [];
  }
}

// ---- Clock lab ----
export async function loadClockReport<T>(username: string): Promise<T | null> {
  return readJson<T>(path.join(userDir(username), "clock.json"));
}
export async function saveClockReport(username: string, report: unknown): Promise<void> {
  await writeJson(path.join(userDir(username), "clock.json"), report);
}

// ---- Today's training: every first attempt, so progress can be shown over weeks ----
export async function loadTrainingLog<T>(username: string): Promise<T[]> {
  return (await readJson<T[]>(path.join(userDir(username), "training-log.json"))) ?? [];
}
export async function appendTrainingLog(username: string, entry: unknown): Promise<void> {
  const log = await loadTrainingLog<unknown>(username);
  log.push(entry);
  await writeJson(path.join(userDir(username), "training-log.json"), log.slice(-5000));
}

// ---- Auto-refresh status (so any page can show progress, even after a reload) ----
export async function loadRefreshStatus<T>(username: string): Promise<T | null> {
  return readJson<T>(path.join(userDir(username), "refresh.json"));
}
export async function saveRefreshStatus(username: string, status: unknown): Promise<void> {
  await writeJson(path.join(userDir(username), "refresh.json"), status);
}

// ---- Maia: cached human-move predictions, keyed by model rating + position ----
export async function loadMaiaCache(username: string): Promise<Record<string, Record<string, number>>> {
  return (await readJson<Record<string, Record<string, number>>>(path.join(userDir(username), "maia.json"))) ?? {};
}
export async function saveMaiaCache(username: string, cache: Record<string, Record<string, number>>): Promise<void> {
  await writeJson(path.join(userDir(username), "maia.json"), cache);
}

// ---- Lessons: the coach's take on each example, keyed "<concept>|<gameId>:<ply>" ----
export async function loadLessonTakes<T>(username: string): Promise<Record<string, T>> {
  return (await readJson<Record<string, T>>(path.join(userDir(username), "lesson-takes.json"))) ?? {};
}
export async function saveLessonTakes(username: string, takes: Record<string, unknown>): Promise<void> {
  await writeJson(path.join(userDir(username), "lesson-takes.json"), takes);
}

/** Each review's file time, so derived indexes can tell which reviews changed. */
export async function analysisTimes(username: string): Promise<Map<string, number>> {
  const dir = path.join(userDir(username), "analysis");
  let files: string[];
  try {
    files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json"));
  } catch {
    return new Map();
  }
  const out = new Map<string, number>();
  await Promise.all(files.map(async (f) => {
    try {
      out.set(f.slice(0, -5), (await fs.stat(path.join(dir, f))).mtimeMs);
    } catch { /* removed meanwhile */ }
  }));
  return out;
}

// ---- Review index: a compact digest of every review (reviews are ~130 KB each, thousands of them) ----
export async function loadReviewIndex<T>(username: string): Promise<Record<string, T>> {
  return (await readJson<Record<string, T>>(path.join(userDir(username), "review-index.json"))) ?? {};
}
export async function saveReviewIndex(username: string, index: Record<string, unknown>): Promise<void> {
  await writeJson(path.join(userDir(username), "review-index.json"), index);
}

// ---- Background review of the whole history ----
export async function loadBackfillStatus<T>(username: string): Promise<T | null> {
  return readJson<T>(path.join(userDir(username), "backfill.json"));
}
export async function saveBackfillStatus(username: string, status: unknown): Promise<void> {
  await writeJson(path.join(userDir(username), "backfill.json"), status);
}

// ---- Ask the coach: answers to first questions, keyed by position, review and question ----
export async function loadAskCache<T>(username: string): Promise<Record<string, T>> {
  return (await readJson<Record<string, T>>(path.join(userDir(username), "ask-cache.json"))) ?? {};
}
export async function saveAskCache(username: string, cache: Record<string, unknown>): Promise<void> {
  await writeJson(path.join(userDir(username), "ask-cache.json"), cache);
}

// ---- Drills: concept and tactic motif per reviewed mistake, keyed "<gameId>:<ply>:<bestUci>" ----
export async function loadDrillTags<T>(username: string): Promise<{ v: number; tags: Record<string, T> } | null> {
  return readJson<{ v: number; tags: Record<string, T> }>(path.join(userDir(username), "drill-tags.json"));
}
export async function saveDrillTags(username: string, data: { v: number; tags: Record<string, unknown> }): Promise<void> {
  await writeJson(path.join(userDir(username), "drill-tags.json"), data);
}

export async function loadDrillPlans<T>(username: string): Promise<T[]> {
  return (await readJson<T[]>(path.join(userDir(username), "drill-plan.json"))) ?? [];
}
export async function saveDrillPlans(username: string, plans: unknown[]): Promise<void> {
  await writeJson(path.join(userDir(username), "drill-plan.json"), plans);
}

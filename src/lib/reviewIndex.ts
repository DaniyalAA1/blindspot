// A compact digest of every engine review: the moments to train and the chances the opponent gave.
// Reviews are ~130 KB each, and the whole-history review makes thousands of them, so the profile,
// the trainer and the lessons read this index instead of every review file. It is rebuilt
// incrementally: a review whose file changed (or is new) is re-read, nothing else.
import { findChances, MISSED_PUNISH_TAG, type Chance } from "./chances";
import { analysisTimes, analysisTimesOf, loadAnalysis, loadGame, loadReviewIndex, saveReviewIndex, takeAnalysisWrites } from "./store";
import type { Color, GameAnalysis } from "./types";

// replyUci: Stockfish's best reply to the move played (what the mistake allowed), null after the last move.
export type DigestMoment = GameAnalysis["moments"][number] & { bestSan: string | null; bestUci: string | null; replyUci?: string | null };

export const DIGEST_VERSION = 3; // 3: replyUci

export interface ReviewDigest {
  v: number; // DIGEST_VERSION: older digests are rebuilt from their review
  t: number; // the review file's mtime when digested
  depth: number;
  moments: DigestMoment[]; // missed-punish tag already added
  chances: Chance[];
  accuracy: number | null; // the player's accuracy in this game (null if they weren't playing)
}

/** Pure: the parts of a review that the profile, trainer and lessons need. */
export function digestReview(a: Pick<GameAnalysis, "plies" | "moments" | "depth" | "accuracy">, userColor: Color | null, t = 0): ReviewDigest {
  const chances = findChances(a.plies, userColor);
  const missed = new Set(chances.filter((c) => !c.punished).map((c) => c.replyPly));
  const moments = (a.moments ?? []).map((m) => {
    const p = a.plies[m.ply - 1];
    const tags = missed.has(m.ply) && !m.tags.includes(MISSED_PUNISH_TAG) ? [...m.tags, MISSED_PUNISH_TAG] : m.tags;
    return { ...m, tags, bestSan: p?.bestSan ?? null, bestUci: p?.bestUci ?? null, replyUci: a.plies[m.ply]?.bestUci ?? null };
  });
  return { v: DIGEST_VERSION, t, depth: a.depth, moments, chances, accuracy: userColor ? a.accuracy?.[userColor] ?? null : null };
}

const cache: Map<string, Record<string, ReviewDigest>> =
  ((globalThis as { __blindspotReviewIndex?: Map<string, Record<string, ReviewDigest>> }).__blindspotReviewIndex ??= new Map());
const inflight = new Map<string, Promise<Record<string, ReviewDigest>>>();
const generations: Map<string, number> =
  ((globalThis as { __blindspotReviewGen?: Map<string, number> }).__blindspotReviewGen ??= new Map());

/** Goes up whenever a player's review index changes, so derived data can be cached until then. */
export function reviewGeneration(username: string): number {
  return generations.get(username.toLowerCase()) ?? 0;
}

/** gameId -> digest for every review on disk, kept current. Treat the result as read-only. */
export function loadReviewDigests(username: string): Promise<Record<string, ReviewDigest>> {
  const key = username.toLowerCase();
  const running = inflight.get(key);
  if (running) return running;
  const job = refresh(username, key).finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

// A full scan stats every review file; between scans, only reviews this process wrote are re-read.
const FULL_SCAN_MS = 60_000;
const lastFullScan: Map<string, number> =
  ((globalThis as { __blindspotIndexScan?: Map<string, number> }).__blindspotIndexScan ??= new Map());

async function refresh(username: string, key: string): Promise<Record<string, ReviewDigest>> {
  const cached = cache.get(key);
  const index = cached ?? (await loadReviewIndex<ReviewDigest>(username));
  const full = !cached || Date.now() - (lastFullScan.get(key) ?? 0) > FULL_SCAN_MS;
  const written = takeAnalysisWrites(username);
  const times = full ? await analysisTimes(username) : await analysisTimesOf(username, written);
  if (full) lastFullScan.set(key, Date.now());
  let changed = false;
  if (full) {
    for (const id of Object.keys(index)) {
      if (!times.has(id)) { delete index[id]; changed = true; }
    }
  }
  for (const [id, t] of times) {
    if (index[id]?.t === t && index[id].v === DIGEST_VERSION) continue;
    const a = await loadAnalysis(username, id);
    if (!a) continue;
    const game = await loadGame(username, a.gameId);
    index[id] = digestReview(a, game?.userColor ?? null, t);
    changed = true;
  }
  cache.set(key, index);
  if (changed || !generations.has(key)) generations.set(key, (generations.get(key) ?? 0) + 1);
  if (changed && Object.keys(index).length) await saveReviewIndex(username, index);
  return index;
}

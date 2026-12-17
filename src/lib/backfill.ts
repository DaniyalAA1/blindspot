// Whole-history review: engine-review every game the player hasn't reviewed yet, newest first, at a
// lower depth, in the background (server only). Stockfish runs in child processes, so the server
// stays responsive; one game at a time keeps the engine queue short for anything interactive.
// Progress is saved after every game; the queue is rebuilt from what is on disk, so stopping,
// pausing or a server restart loses nothing.
import { backfillEta, backfillQueue, BACKFILL_DEPTH, MIN_PLIES } from "./backfillPlan";
import { analyzeAndTag, rebuildProfile } from "./profile";
import { listAnalyzedIds, loadBackfillStatus, loadGame, loadGames, saveBackfillStatus } from "./store";

export interface BackfillStatus {
  state: "idle" | "running" | "paused" | "done" | "error" | "interrupted";
  depth: number;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
  eligible: number; // games long enough to review
  reviewed: number; // of those, reviewed so far (any depth)
  thisRun: number; // reviewed by this run
  mistakes: number; // mistakes (10+ win%) found by this run
  current: string | null; // "vs opponent, Mon YYYY"
  etaSeconds: number | null;
  errors: number;
  lastError?: string;
}

const PROFILE_EVERY = 25; // rebuild the profile (and the review index) every N games
const STALE_MS = 3 * 60_000;

type Job = { stop: boolean; done: Promise<void> };
const jobs: Map<string, Job> = ((globalThis as { __blindspotBackfill?: Map<string, Job> }).__blindspotBackfill ??= new Map());

const idle = (): BackfillStatus => ({
  state: "idle", depth: BACKFILL_DEPTH, startedAt: 0, updatedAt: 0, eligible: 0, reviewed: 0, thisRun: 0,
  mistakes: 0, current: null, etaSeconds: null, errors: 0,
});

async function counts(username: string) {
  const [games, ids] = await Promise.all([loadGames(username), listAnalyzedIds(username)]);
  const analyzed = new Set(ids);
  const eligible = games.filter((g) => g.userColor && g.plies.length >= MIN_PLIES);
  const queue = backfillQueue(
    eligible.map((g) => ({ id: g.id, endTime: g.endTime, mine: true, plies: g.plies.length })),
    analyzed,
  );
  return { eligible: eligible.length, reviewed: eligible.length - queue.length, queue };
}

export async function backfillStatus(username: string): Promise<BackfillStatus> {
  const s = await loadBackfillStatus<BackfillStatus>(username);
  if (!s) {
    const { eligible, reviewed } = await counts(username);
    return { ...idle(), eligible, reviewed };
  }
  // "running" with no job in this process: the server restarted mid-run.
  if (s.state === "running" && !jobs.has(username) && Date.now() - s.updatedAt > STALE_MS) return { ...s, state: "interrupted" };
  return s;
}

/** Starts (or resumes) the whole-history review unless it is already running; resolves when it ends. */
export function startBackfill(username: string): Promise<void> {
  const running = jobs.get(username);
  if (running) { running.stop = false; return running.done; } // un-pause a run that hasn't stopped yet
  const job: Job = { stop: false, done: Promise.resolve() };
  job.done = run(username, job).finally(() => jobs.delete(username));
  jobs.set(username, job);
  return job.done;
}

/** Asks the running review to stop after the current game. */
export function pauseBackfill(username: string): boolean {
  const job = jobs.get(username);
  if (job) job.stop = true;
  return !!job;
}

async function run(username: string, job: Job) {
  const { eligible, reviewed, queue } = await counts(username);
  const games = await loadGames(username);
  const plies = new Map(games.map((g) => [g.id, g.plies.length + 1]));
  let positionsLeft = queue.reduce((n, id) => n + (plies.get(id) ?? 0), 0);
  let positionsDone = 0;

  const status: BackfillStatus = {
    ...idle(), state: "running", startedAt: Date.now(), updatedAt: Date.now(), eligible, reviewed,
  };
  const save = async () => {
    status.updatedAt = Date.now();
    await saveBackfillStatus(username, status);
  };
  await save();

  let streak = 0;
  for (const id of queue) {
    if (job.stop) break;
    const game = await loadGame(username, id);
    if (!game) continue;
    const opp = (game.userColor === "w" ? game.black : game.white).username;
    const when = new Date(game.endTime * 1000).toLocaleDateString("en-US", { month: "short", year: "numeric" });
    status.current = `vs ${opp}, ${when}`;
    await save();
    try {
      const a = await analyzeAndTag(username, game, undefined, { depth: BACKFILL_DEPTH, rebuild: false, background: true });
      status.mistakes += a.moments.filter((m) => m.winLoss >= 10).length;
      status.thisRun++;
      status.reviewed++;
      streak = 0;
    } catch (e) {
      status.errors++;
      status.lastError = e instanceof Error ? e.message : String(e);
      if (++streak >= 5) { status.state = "error"; break; } // something is wrong with the engine: stop
    }
    const n = plies.get(id) ?? 0;
    positionsDone += n;
    positionsLeft -= n;
    status.etaSeconds = backfillEta(positionsDone, (Date.now() - status.startedAt) / 1000, positionsLeft);
    if (status.thisRun % PROFILE_EVERY === 0 && status.thisRun) await rebuildProfile(username);
  }

  await rebuildProfile(username);
  if (status.state !== "error") status.state = job.stop ? "paused" : "done";
  status.current = null;
  status.etaSeconds = status.state === "paused" ? status.etaSeconds : null;
  if (status.state === "done") status.finishedAt = Date.now();
  await save();
}

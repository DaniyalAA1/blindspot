// Auto-refresh after import: keeps reviews, the clock report and scanned openings current, in the
// background, one task at a time, with progress saved so any page can show it (server only).
import { CLOCK_REPORT_VERSION, type ClockReport } from "./clock";
import { scanClock } from "./clockScan";
import { leakId, OPENING_REPORT_VERSION, type OpeningReport } from "./openings";
import { scanOpening } from "./openingScan";
import { analyzeAndTag, getProfile } from "./profile";
import { planRefresh, type RefreshTask } from "./refreshPlan";
import {
  listAnalyzedIds, listOpeningReports, loadClockReport, loadGame, loadGames, loadOpeningReport,
  loadRefreshStatus, saveClockReport, saveOpeningReport, saveRefreshStatus,
} from "./store";

export interface RefreshStatus {
  state: "running" | "done" | "error" | "idle" | "interrupted";
  reason: string;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
  tasks: { label: string; state: "pending" | "running" | "done" | "error"; detail?: string }[];
  progress: { done: number; total: number } | null;
  summary: string[];
}

const running = new Map<string, Promise<void>>();
const STALE_MS = 3 * 60_000;

export async function refreshStatus(username: string): Promise<RefreshStatus> {
  const s = await loadRefreshStatus<RefreshStatus>(username);
  if (!s) return { state: "idle", reason: "", startedAt: 0, updatedAt: 0, tasks: [], progress: null, summary: [] };
  // A "running" status with no job in this process means the server restarted mid-refresh.
  if (s.state === "running" && !running.has(username) && Date.now() - s.updatedAt > STALE_MS) return { ...s, state: "interrupted" };
  return s;
}

/** Starts a refresh unless one is already running for this player; resolves when it finishes. */
export function runRefresh(username: string, reason: string): Promise<void> {
  const existing = running.get(username);
  if (existing) return existing;
  const job = doRefresh(username, reason).finally(() => running.delete(username));
  running.set(username, job);
  return job;
}

async function doRefresh(username: string, reason: string) {
  const [games, analyzedIds, reports, clock, profile] = await Promise.all([
    loadGames(username), listAnalyzedIds(username), listOpeningReports<OpeningReport>(username),
    loadClockReport<ClockReport>(username), getProfile(username),
  ]);
  const tasks = planRefresh({
    games: games.map((g) => ({ id: g.id, endTime: g.endTime, mine: !!g.userColor, plies: g.plies.length })),
    analyzedIds,
    reports: reports.map((r) => ({ color: r.color, family: r.family, games: r.games, version: r.version })),
    openingGames: Object.fromEntries(profile.openings.map((o) => [`${o.color}|${o.name}`, o.games])),
    openingVersion: OPENING_REPORT_VERSION,
    clock: clock ? { version: clock.version, createdAt: clock.createdAt, gamesScanned: clock.gamesScanned } : null,
    clockVersion: CLOCK_REPORT_VERSION,
  });

  const status: RefreshStatus = {
    state: "running", reason, startedAt: Date.now(), updatedAt: Date.now(),
    tasks: tasks.map((t) => ({ label: t.label, state: "pending" })), progress: null, summary: [],
  };
  let lastSave = 0;
  const save = async (force = false) => {
    status.updatedAt = Date.now();
    if (!force && status.updatedAt - lastSave < 1500) return;
    lastSave = status.updatedAt;
    await saveRefreshStatus(username, status);
  };
  await save(true);

  let newMistakes = 0, reviewed = 0;
  for (const [i, task] of tasks.entries()) {
    status.tasks[i].state = "running";
    status.progress = null;
    await save(true);
    const onProgress = (done: number, total: number) => { status.progress = { done, total }; void save(); };
    try {
      const detail = await runTask(username, task, onProgress);
      status.tasks[i].state = "done";
      status.tasks[i].detail = detail.text;
      if (task.kind === "analyze") { reviewed++; newMistakes += detail.count ?? 0; }
      else if (detail.text) status.summary.push(detail.text);
    } catch (e) {
      status.tasks[i].state = "error";
      status.tasks[i].detail = e instanceof Error ? e.message : String(e);
    }
  }
  if (reviewed) status.summary.unshift(`Reviewed ${reviewed} new game${reviewed > 1 ? "s" : ""}: ${newMistakes} new mistake${newMistakes === 1 ? "" : "s"} to train.`);
  if (!tasks.length) status.summary.push("Everything was already up to date.");
  status.state = status.tasks.some((t) => t.state === "error") && !status.tasks.some((t) => t.state === "done") ? "error" : "done";
  status.progress = null;
  status.finishedAt = Date.now();
  await save(true);
}

async function runTask(username: string, task: RefreshTask, onProgress: (d: number, t: number) => void): Promise<{ text: string; count?: number }> {
  if (task.kind === "analyze") {
    const game = await loadGame(username, task.gameId);
    if (!game) return { text: "" };
    const a = await analyzeAndTag(username, game, onProgress, { background: true });
    const opp = (game.userColor === "w" ? game.black : game.white).username;
    const count = a.moments.filter((m) => m.winLoss >= 10).length;
    return { text: `vs ${opp}: ${count} mistake${count === 1 ? "" : "s"}`, count };
  }
  if (task.kind === "clock") {
    const before = await loadClockReport<ClockReport>(username);
    const report = await scanClock(username, task.games, onProgress);
    await saveClockReport(username, report);
    const oldIds = new Set([...(before?.missedAttacks ?? []), ...(before?.quietMisses ?? [])].map((m) => `${m.gameId}:${m.ply}`));
    const fresh = [...report.missedAttacks, ...(report.quietMisses ?? [])].filter((m) => !oldIds.has(`${m.gameId}:${m.ply}`)).length;
    return { text: `Clock lab: ${report.gamesScanned} recent games re-judged${fresh ? `, ${fresh} new positions for Spot it fast and Pick a plan` : ""}.` };
  }
  const cached = await loadOpeningReport<OpeningReport>(username, task.color, task.family);
  const report = await scanOpening(username, task.color, task.family, onProgress);
  if (cached?.ideas?.coach && report.ideas && cached.ideas.fen === report.ideas.fen) report.ideas.coach = cached.ideas.coach;
  await saveOpeningReport(username, task.color, task.family, report);
  const id = (l: OpeningReport["leaks"][number]) => leakId(report.color, l.key, l.uci);
  const old = new Set((cached?.leaks ?? []).filter((l) => !l.practical).map(id));
  const live = report.leaks.filter((l) => !l.practical);
  const added = live.filter((l) => !old.has(id(l))).length;
  const games = report.games - (cached?.games ?? 0);
  return { text: `${task.family} as ${task.color === "w" ? "White" : "Black"}: ${games > 0 ? `${games} new games, ` : ""}${live.length} habit${live.length === 1 ? "" : "s"} to fix${added ? ` (${added} new)` : ""}.` };
}

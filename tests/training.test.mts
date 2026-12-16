import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSession, dueOrder, trainingProgress, weekKey, type LogEntry, type TrainItem, type TrainSource } from "../src/lib/training";

const NOW = Date.UTC(2026, 11, 16, 12);
const DAY = 86_400_000;
let n = 0;
function item(source: TrainSource, cost: number, puzzle: TrainItem["puzzle"] = null): TrainItem {
  const id = `${source}-${n++}`;
  return { id, puzzleKey: id, source, fen: "", color: "w", title: "", context: "", cost, timeLimit: null, gameHref: null, puzzle, goodUcis: [], learnable: null };
}
const rec = (streak: number, due: number) => ({ attempts: 1, solved: streak ? 1 : 0, streak, lastSeen: 0, due });

test("due order: due misses, then new (costliest first), then due reviews; not-yet-due left out", () => {
  const missed = item("clock", 5, rec(0, NOW - 1));
  const big = item("clock", 50), small = item("clock", 10);
  const review = item("clock", 99, rec(2, NOW - 1));
  const later = item("clock", 99, rec(1, NOW + DAY));
  assert.deepEqual(dueOrder([later, review, small, big, missed], NOW).map((x) => x.id), [missed.id, big.id, small.id, review.id]);
});

test("session: slots follow cost, at least 2 per source, interleaved", () => {
  const pools = {
    blindspot: Array.from({ length: 20 }, () => item("blindspot", 10)),
    opening: Array.from({ length: 20 }, () => item("opening", 10)),
    clock: Array.from({ length: 20 }, () => item("clock", 10)),
    quiet: [],
  };
  const s = buildSession(pools, { blindspot: 1, opening: 8, clock: 1, quiet: 3 }, 12, NOW);
  assert.equal(s.length, 12);
  const count = (src: TrainSource) => s.filter((x) => x.source === src).length;
  assert.equal(count("blindspot"), 2);
  assert.equal(count("clock"), 2);
  assert.equal(count("opening"), 8);
  assert.notEqual(s[0].source === s[1].source && s[1].source === s[2].source && s[2].source === s[3].source, true, "not four in a row from one source");
});

test("session: tops up from other sources when one runs dry, skips empty ones", () => {
  const pools = { blindspot: [item("blindspot", 10)], opening: Array.from({ length: 20 }, () => item("opening", 10)), clock: [], quiet: [] };
  const s = buildSession(pools, { blindspot: 5, opening: 1, clock: 5, quiet: 0 }, 10, NOW);
  assert.equal(s.length, 10);
  assert.equal(s.filter((x) => x.source === "blindspot").length, 1);
});

test("progress: streak, weekly solve rate and speed against the time limit", () => {
  const log: LogEntry[] = [
    { t: NOW - 2 * DAY, source: "clock", id: "tm-a", solved: true, secs: 4 },
    { t: NOW - DAY, source: "clock", id: "tm-a", solved: true, secs: 20 },
    { t: NOW - DAY, source: "opening", id: "op-b", solved: false, secs: 9 },
    { t: NOW - 30 * DAY, source: "opening", id: "op-b", solved: false, secs: 9 },
  ];
  const p = trainingProgress(log, { "tm-a": 10 }, NOW);
  assert.equal(p.streakDays, 2, "today not trained yet still keeps yesterday's streak");
  assert.equal(p.today, 0);
  const wk = p.weeks.find((w) => w.week === weekKey(NOW - DAY))!;
  assert.ok(wk.n >= 2);
  assert.equal(p.weeks.reduce((a, w) => a + w.byFast, 0), 1, "only the 4s solve beat the 10s line");
  assert.equal(p.bySource.opening.n, 2);
});

test("learnable-first: a miss most of your peers find beats an equally costly one few find", () => {
  const easy = { ...item("blindspot", 30), learnable: 0.6 };
  const hard = { ...item("blindspot", 30), learnable: 0.08 };
  const bigHard = { ...item("blindspot", 40), learnable: 0.05 };
  const unknown = { ...item("blindspot", 30), learnable: null };
  const order = dueOrder([hard, bigHard, unknown, easy], NOW).map((x) => x.id);
  assert.equal(order[0], easy.id, "learnable first");
  assert.equal(order[1], unknown.id, "unknown counts as average");
  assert.equal(order[order.length - 1], hard.id);
});

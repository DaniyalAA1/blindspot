import assert from "node:assert/strict";
import { test } from "node:test";
import { compare, monthly, rates, trendOf, type ProgressGame } from "../src/lib/progress";

const DAY = 86_400;
const T0 = Date.UTC(2025, 0, 15) / 1000;
const game = (day: number, accuracy: number, moments: [number, string, string, string[]][] = []): ProgressGame => ({
  endTime: T0 + day * DAY, timeClass: "blitz", accuracy,
  moments: moments.map(([winLoss, classification, phase, tags]) => ({ winLoss, classification, phase, tags })),
});

test("rates are per game; tiny slips don't count toward patterns", () => {
  const r = rates([
    game(0, 80, [[20, "blunder", "middlegame", ["hanging-piece"]], [6, "inaccuracy", "opening", ["center"]]]),
    game(1, 90, [[12, "mistake", "endgame", ["hanging-piece"]]]),
  ]);
  assert.equal(r.games, 2);
  assert.equal(r.accuracy, 85);
  assert.equal(r.mistakes, 1);
  assert.equal(r.blunders, 0.5);
  assert.deepEqual(r.tags, { "hanging-piece": 1 });
  assert.deepEqual(r.phases, { middlegame: 0.5, endgame: 0.5 });
});

test("months are oldest first, and thin months are left out", () => {
  const gs = [...Array.from({ length: 5 }, (_, i) => game(i, 70)), ...Array.from({ length: 2 }, (_, i) => game(40 + i, 90)), ...Array.from({ length: 6 }, (_, i) => game(70 + i, 80))];
  assert.deepEqual(monthly(gs).map((m) => [m.month, m.games]), [["2025-01", 5], ["2025-03", 6]]);
});

test("now is compared with the same stretch a year earlier", () => {
  const then = Array.from({ length: 20 }, (_, i) => game(i, 70, [[15, "blunder", "middlegame", ["hanging-piece"]]]));
  const now = Array.from({ length: 20 }, (_, i) => game(400 + i, 85));
  const c = compare([...then, ...now])!;
  assert.equal(c.label, "a year ago");
  assert.equal(c.then.accuracy, 70);
  assert.equal(c.now.accuracy, 85);
  assert.equal(c.then.tags["hanging-piece"], 1);
});

test("without games a year back, it compares with when the player started", () => {
  const gs = Array.from({ length: 200 }, (_, i) => game(i, 60 + i / 10));
  const c = compare(gs)!;
  assert.equal(c.label, "when you started");
  assert.ok(c.now.accuracy! > c.then.accuracy!);
  assert.equal(compare(gs.slice(0, 10)), null);
});

test("a trend needs a real change", () => {
  assert.equal(trendOf(1.0, 0.6), "better");
  assert.equal(trendOf(0.5, 0.8), "worse");
  assert.equal(trendOf(1.0, 0.9), "same"); // 10%
  assert.equal(trendOf(0.1, 0.06), "same"); // too small to matter
});

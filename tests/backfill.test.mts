import assert from "node:assert/strict";
import { test } from "node:test";
import { backfillEta, backfillQueue } from "../src/lib/backfillPlan";
import { digestReview } from "../src/lib/reviewIndex";
import type { PlyAnalysis } from "../src/lib/types";

test("the queue is the player's unreviewed games, newest first, skipping very short ones", () => {
  const games = [
    { id: "old", endTime: 100, mine: true, plies: 60 },
    { id: "new", endTime: 300, mine: true, plies: 60 },
    { id: "done", endTime: 400, mine: true, plies: 60 },
    { id: "short", endTime: 500, mine: true, plies: 6 },
    { id: "notmine", endTime: 600, mine: false, plies: 60 },
  ];
  assert.deepEqual(backfillQueue(games, new Set(["done"])), ["new", "old"]);
});

test("the time left comes from the pace so far, once there is enough to go on", () => {
  assert.equal(backfillEta(100, 10, 1000), null);
  assert.equal(backfillEta(1000, 50, 4000), 200); // 20 positions/s
});

const ply = (n: number, winLoss: number, over: Partial<PlyAnalysis> = {}) => ({
  ply: n, color: n % 2 === 1 ? "w" : "b", san: `m${n}`, uci: "e2e4", winLoss, winBefore: 50, winAfter: 50 - winLoss,
  bestSan: `best${n}`, bestUci: `b${n}`, isBest: winLoss === 0, cpLoss: 0, classification: "good", evalBefore: null, evalAfter: null, ...over,
}) as unknown as PlyAnalysis;

test("a review digest keeps the moments with best moves and tags a missed punishment", () => {
  const plies = [ply(1, 0), ply(2, 30), ply(3, 20)];
  const moments = [{ ply: 3, san: "m3", classification: "blunder" as const, phase: "middlegame", winLoss: 20, tags: ["hanging-piece"] }];
  const d = digestReview({ plies, moments, depth: 12, accuracy: { w: 81.5, b: 70 } }, "w", 123);
  assert.equal(d.accuracy, 81.5);
  assert.equal(d.t, 123);
  assert.equal(d.depth, 12);
  assert.equal(d.chances.length, 1);
  assert.equal(d.chances[0].punished, false);
  assert.deepEqual(d.moments[0].tags, ["hanging-piece", "missed-punish"]);
  assert.equal(d.moments[0].bestSan, "best3");
  assert.equal(d.moments[0].bestUci, "b3");
});

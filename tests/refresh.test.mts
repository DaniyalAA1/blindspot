import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_NEW_ANALYSES, planRefresh, type RefreshInputs } from "../src/lib/refreshPlan";

const base = (over: Partial<RefreshInputs> = {}): RefreshInputs => ({
  games: Array.from({ length: 20 }, (_, i) => ({ id: `g${i}`, endTime: 1_800_000_000 + i, mine: true, plies: 60 })),
  analyzedIds: ["g0"],
  reports: [],
  openingGames: {},
  openingVersion: 2,
  clock: null,
  clockVersion: 3,
  ...over,
});

test("reviews the newest unreviewed games, capped", () => {
  const tasks = planRefresh(base());
  const ids = tasks.filter((t) => t.kind === "analyze").map((t) => (t.kind === "analyze" ? t.gameId : ""));
  assert.equal(ids.length, MAX_NEW_ANALYSES);
  assert.equal(ids[0], "g19", "newest first");
});

test("never starts reviewing for a player who has reviewed nothing", () => {
  assert.equal(planRefresh(base({ analyzedIds: [] })).filter((t) => t.kind === "analyze").length, 0);
});

test("clock report: refreshed when older than the newest game or in an old format, and only if built", () => {
  const newest = (1_800_000_000 + 19) * 1000;
  assert.equal(planRefresh(base()).some((t) => t.kind === "clock"), false);
  assert.equal(planRefresh(base({ clock: { version: 3, createdAt: newest + 1, gamesScanned: 493 } })).some((t) => t.kind === "clock"), false);
  const stale = planRefresh(base({ clock: { version: 3, createdAt: newest - 1, gamesScanned: 493 } })).find((t) => t.kind === "clock");
  assert.ok(stale && stale.kind === "clock" && stale.games === 500, "keeps the player's scan size");
  assert.ok(planRefresh(base({ clock: { version: 2, createdAt: newest + 1, gamesScanned: 150 } })).some((t) => t.kind === "clock"));
});

test("openings: only scanned ones whose game count or format changed", () => {
  const tasks = planRefresh(base({
    reports: [
      { color: "w", family: "Vienna Game", games: 422, version: 2 },
      { color: "b", family: "Scotch Game", games: 111, version: 2 },
      { color: "b", family: "Gone Opening", games: 5, version: 2 },
    ],
    openingGames: { "w|Vienna Game": 425, "b|Scotch Game": 111, "w|Italian Game": 300 },
  })).filter((t) => t.kind === "opening");
  assert.deepEqual(tasks.map((t) => (t.kind === "opening" ? t.family : "")), ["Vienna Game"]);
});

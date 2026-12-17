import assert from "node:assert/strict";
import { test } from "node:test";
import { primaryConcept } from "../src/lib/concepts";
import { rankLessons, recencyWeight, type LessonMoment } from "../src/lib/lessons";

const NOW = Date.UTC(2026, 11, 16);
const daysAgo = (d: number) => Math.floor(NOW / 1000) - d * 86_400;
let n = 0;
const m = (concept: LessonMoment["concept"], winLoss: number, age = 10, over: Partial<LessonMoment> = {}): LessonMoment => {
  const id = `g${n++}`;
  return { key: `${id}:20`, gameId: id, endTime: daysAgo(age), winLoss, concept, specific: false, solved: null, ...over };
};

test("primary concept: material problems first, then board-specific ideas, never the vague catch-all", () => {
  assert.equal(primaryConcept(["pawn-structure", "hung-piece"], []), "loose-pieces");
  assert.equal(primaryConcept(["passive-pieces"], ["blocked-bishop"]), "blocked-bishop");
  assert.equal(primaryConcept(["missed-tactic", "missed-punish"], []), "what-changed");
  assert.equal(primaryConcept(["positional"], []), null);
});

test("lessons are ranked by points at stake, weighted toward recent games", () => {
  const ms = [
    m("loose-pieces", 30, 200), m("loose-pieces", 30, 200), m("loose-pieces", 30, 200), // 0.9 points, all old
    m("blocked-bishop", 20), m("blocked-bishop", 20), m("blocked-bishop", 15, 10, { specific: true }), // 0.55, recent: roi 1.1
    m("center", 40), m("center", 40), // only 2: below the minimum
  ];
  const ls = rankLessons(ms, [], { now: NOW });
  assert.deepEqual(ls.map((l) => l.concept), ["blocked-bishop", "loose-pieces"]);
  assert.equal(ls[0].points, 0.6); // 0.55 rounded
  assert.equal(ls[0].examples[0], ms[5].key, "the example with a concrete board fact comes first");
  assert.equal(ls[1].share, Math.round((90 / 225) * 100));
});

test("trend and mastery", () => {
  const reviewed = [...Array(5)].map((_, i) => ({ gameId: `r${i}`, endTime: daysAgo(5) })).concat([...Array(6)].map((_, i) => ({ gameId: `o${i}`, endTime: daysAgo(200) })));
  const ms = [m("trades", 10, 5, { solved: true }), m("trades", 10, 200, { solved: false }), m("trades", 10, 200), m("trades", 10, 200)];
  const [l] = rankLessons(ms, reviewed, { now: NOW });
  assert.deepEqual(l.trend, { recentRate: 0.2, earlierRate: 0.5, earlierLabel: "before that", status: "better" });
  assert.deepEqual(l.mastery, { tried: 2, solved: 1 });
  assert.equal(l.recentCount, 1);
  assert.equal(l.lastSeen, daysAgo(5));
});

test("recency: an old habit you fixed ranks below a smaller one you still have; examples come from recent games", () => {
  const now = NOW / 1000;
  assert.equal(recencyWeight(now, now), 1);
  assert.ok(Math.abs(recencyWeight(daysAgo(182), now) - 0.5) < 1e-9);
  assert.ok(Math.abs(recencyWeight(daysAgo(364), now) - 0.25) < 1e-9);
  const old = [...Array(10)].map(() => m("loose-pieces", 20, 700)); // 2.0 points, two years ago
  const fresh = [...Array(5)].map(() => m("center", 20, 20)); // 1.0 point, this month
  const ls = rankLessons([...old, ...fresh], [], { now: NOW });
  assert.deepEqual(ls.map((l) => l.concept), ["center", "loose-pieces"]);
  assert.ok(ls[1].points > ls[0].points, "points stay unweighted: the lesson still says what it cost in total");

  const ex = [m("trades", 30, 600), m("trades", 25, 400), m("trades", 12, 10), m("trades", 10, 30), m("trades", 9, 20)];
  const [l] = rankLessons(ex, [], { now: NOW });
  assert.deepEqual(l.examples, [ex[2].key, ex[3].key, ex[4].key], "a 12% mistake last week beats a 30% one from 2025 as an example");
});

test("trend compares the last 90 days with the year before when there's enough of it", () => {
  const reviewed = [
    ...[...Array(10)].map((_, i) => ({ gameId: `a${i}`, endTime: daysAgo(30) })),
    ...[...Array(20)].map((_, i) => ({ gameId: `b${i}`, endTime: daysAgo(200) })),
    ...[...Array(50)].map((_, i) => ({ gameId: `c${i}`, endTime: daysAgo(800) })),
  ];
  const ms = [...Array(5)].map(() => m("trades", 10, 30)).concat([...Array(4)].map(() => m("trades", 10, 200)), [...Array(40)].map(() => m("trades", 10, 800)));
  const [l] = rankLessons(ms, reviewed, { now: NOW });
  assert.deepEqual(l.trend, { recentRate: 0.5, earlierRate: 0.2, earlierLabel: "the year before", status: "worse" });
});

test("coach's take: sentences naming moves outside the example's data are caught", async () => {
  const { unknownMoves } = await import("../src/lib/lessonCoach");
  const ex = {
    san: "e5", bestSan: "Rhg4", playedSan: ["e5", "dxe5"], bestSan2: ["Rhg4", "Qe7", "Rg6"],
    notes: ["Your opponent had just played 23...Bd7, a mistake worth +14% to you."],
  } as Parameters<typeof unknownMoves>[1];
  assert.deepEqual(unknownMoves("Rhg4 brings the rook to the g-file, and after Qe7 Rg6 the pressure grows.", ex), []);
  assert.deepEqual(unknownMoves("Their Bd7 left g6 weak; Nf5 would have exploited it.", ex), ["Nf5"]);
});

test("then vs now: one example from over a year ago, board-specific and full-depth first", () => {
  const ms = [
    m("trades", 40, 10), m("trades", 20, 400), m("trades", 15, 500, { deep: true }), m("trades", 10, 600, { specific: true }), m("trades", 30, 200),
  ];
  const [l] = rankLessons(ms, [], { now: NOW });
  assert.equal(l.then, ms[3].key);
  const [none] = rankLessons([m("center", 10, 10), m("center", 10, 20), m("center", 10, 30)], [], { now: NOW });
  assert.equal(none.then, null);
});

test("half-life fit: a habit that changed is predicted best by a short memory; too little history uses the default", async () => {
  const { fitHalfLife, HALF_LIFE } = await import("../src/lib/lessons");
  const reviewed: { endTime: number }[] = [];
  const ms: Pick<LessonMoment, "endTime" | "winLoss" | "concept">[] = [];
  for (let d = 0; d < 900; d += 2) {
    reviewed.push({ endTime: daysAgo(d) });
    ms.push({ endTime: daysAgo(d), winLoss: 10, concept: "trades" }); // steady
    // Loose pieces: every game until ~8 months ago, then the player fixed it.
    if (d > 240) ms.push({ endTime: daysAgo(d), winLoss: 30, concept: "loose-pieces" });
  }
  const fit = fitHalfLife(ms, reviewed, { now: NOW });
  assert.ok(fit.fitted && fit.checks >= 3);
  assert.ok(fit.days <= 91, `expected a short half-life, got ${fit.days}`);
  assert.ok(fit.gain > 50, "much better than counting every game the same");

  const steady = fitHalfLife(ms.filter((m) => m.concept === "trades"), reviewed, { now: NOW });
  assert.equal(steady.days, 30, "nothing changed: every weighting ties, so the shortest is kept");

  const short = fitHalfLife(ms.slice(0, 20), reviewed.slice(0, 20), { now: NOW });
  assert.deepEqual([short.fitted, short.days], [false, HALF_LIFE]);
});

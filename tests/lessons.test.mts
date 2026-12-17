import assert from "node:assert/strict";
import { test } from "node:test";
import { primaryConcept } from "../src/lib/concepts";
import { rankLessons, type LessonMoment } from "../src/lib/lessons";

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

test("lessons are ranked by points at stake, recent games counting double", () => {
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
  const reviewed = [...Array(4)].map((_, i) => ({ gameId: `r${i}`, endTime: daysAgo(5) })).concat([...Array(6)].map((_, i) => ({ gameId: `o${i}`, endTime: daysAgo(200) })));
  const ms = [m("trades", 10, 5, { solved: true }), m("trades", 10, 200, { solved: false }), m("trades", 10, 200), m("trades", 10, 200)];
  const [l] = rankLessons(ms, reviewed, { now: NOW });
  assert.deepEqual(l.trend, { recentRate: 0.25, earlierRate: 0.5 });
  assert.deepEqual(l.mastery, { tried: 2, solved: 1 });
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

import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeMoments, type SummaryMoment } from "../src/lib/momentSummary";

const NOW = 1_000_000;
const m = (ply: number, winLoss: number, tags: string[], puzzle: SummaryMoment["puzzle"] = null): SummaryMoment => ({
  gameId: "g", ply, san: "e4", moveNumber: 1, color: "w", classification: "mistake", winLoss, tags, fen: "f", opponent: "o", puzzle,
});

test("the summary keeps the counts, groups and next puzzle the widget shows", () => {
  const ms = [
    m(1, 30, ["hung-piece", "time-trouble"]),
    m(2, 20, ["positional"], { attempts: 1, solved: 0, streak: 0, lastSeen: 0, due: NOW - 1 }),
    m(3, 15, ["hung-piece"], { attempts: 3, solved: 3, streak: 3, lastSeen: 0, due: NOW + 99 }),
    ...Array.from({ length: 20 }, (_, i) => m(10 + i, 10, ["hung-piece"])),
  ];
  const s = summarizeMoments(ms, NOW, () => 0.5);
  assert.equal(s.total, 23);
  assert.deepEqual([s.fresh, s.due, s.mastered], [21, 1, 1]);
  assert.deepEqual(s.groups.map((g) => [g.tag, g.count]), [["hung-piece", 22], ["positional", 1]]); // time tags left out, catch-all last
  assert.equal(s.groups[0].top.length, 12);
  assert.equal(s.groups[0].top[0].ply, 1);
  assert.equal(s.next?.ply, 2); // a missed position that is due comes first
  assert.ok(s.groups[0].sample.length <= 40 && s.groups[0].sample.length > 0);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { addChanceStats, emptyChanceStats, findChances, isMissed, type ChancePly } from "../src/lib/chances";

const p = (ply: number, winLoss: number, over: Partial<ChancePly> = {}): ChancePly => ({
  ply, color: ply % 2 === 1 ? "w" : "b", san: `m${ply}`, winLoss, winBefore: 50, bestSan: `best${ply}`, isBest: winLoss === 0, ...over,
});

test("an opponent mistake answered well is punished", () => {
  const cs = findChances([p(1, 0), p(2, 25), p(3, 1)], "w");
  assert.equal(cs.length, 1);
  assert.deepEqual({ opp: cs[0].oppPly, reply: cs[0].replyPly, gift: cs[0].gift, kept: cs[0].kept, punished: cs[0].punished },
    { opp: 2, reply: 3, gift: 25, kept: 24, punished: true });
});

test("a reply that gives most of the gift back is a missed chance", () => {
  const [c] = findChances([p(1, 0), p(2, 30), p(3, 20)], "w");
  assert.equal(c.punished, false);
  assert.equal(c.givenBack, 20);
  assert.equal(c.kept, 10);
  assert.equal(c.bestSan, "best3");
});

test("small slips by the opponent and the player's own moves are not chances", () => {
  assert.equal(findChances([p(1, 0), p(2, 8), p(3, 8)], "w").length, 0, "opponent slip below the threshold");
  assert.equal(findChances([p(1, 30), p(2, 0)], "w").length, 0, "the player's own mistake is not a chance for them");
  assert.equal(findChances([p(1, 0), p(2, 30)], "w").length, 0, "no reply: the game ended");
  assert.equal(findChances([p(1, 0), p(2, 30), p(3, 30)], null).length, 0, "no player side");
});

test("works for black and when the reply is Stockfish's move despite noise", () => {
  const [c] = findChances([p(1, 40), p(2, 3, { isBest: true })], "b");
  assert.equal(c.punished, true);
  assert.equal(c.givenBack, 0);
});

test("missed threshold: at least 5 points and 40% of the gift", () => {
  assert.equal(isMissed(10, 4), false);
  assert.equal(isMissed(10, 5), true);
  assert.equal(isMissed(50, 15), false, "kept 35 of 50: sloppy but punished");
  assert.equal(isMissed(50, 20), true);
});

test("stats add up across games", () => {
  const s = emptyChanceStats();
  addChanceStats(s, findChances([p(1, 0), p(2, 30), p(3, 20), p(4, 12), p(5, 0)], "w"));
  assert.deepEqual(s, { faced: 2, punished: 1, missed: 1, givenBack: 20, bigFaced: 1, bigPunished: 0 });
});

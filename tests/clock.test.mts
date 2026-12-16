import assert from "node:assert/strict";
import { test } from "node:test";
import { gameFromPgn } from "../src/lib/pgn";
import { clockInsights, openingClocks, summarize, thinkCandidates, thinkThresholds, type JudgedThink } from "../src/lib/clock";

const MOVES = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Bd2 Bxd2+ 8. Nbxd2 d5 9. exd5 Nxd5 10. Qb3 Nce7 11. O-O O-O 12. Rfe1 c6";

function game(id: string, secs: (ply: number) => number, result: "1-0" | "0-1" = "1-0") {
  const g = gameFromPgn(`[White "me"]\n[Black "opp"]\n[Result "${result}"]\n\n${MOVES} ${result}`, "me");
  g.id = id;
  g.timeControl = "180+2";
  g.opening = "Italian Game";
  g.endTime = 1_700_000_000 + Number(id);
  let clock = 180;
  for (const p of g.plies) {
    p.timeSpent = secs(p.ply);
    if (p.color === "w") { clock = clock - p.timeSpent + 2; p.clockAfter = clock; }
  }
  return g;
}

// Ten games of 3-second moves, with one 20-second think at ply 21 (11.Bd2... the 11th white move).
const games = Array.from({ length: 10 }, (_, i) => game(String(i), (ply) => (ply === 21 ? 20 : 3)));

test("long-think threshold is relative to the player's own pace", () => {
  const t = thinkThresholds(games)["180+2"];
  assert.equal(t.median, 3);
  assert.equal(t.long, 9, "3x the median beats 4% of 180s (7.2s) and the 5s floor");
});

test("candidates: every long think, and no early moves", () => {
  const c = thinkCandidates(games, thinkThresholds(games), 200);
  const long = c.filter((x) => x.long);
  assert.equal(long.length, 10);
  assert.ok(long.every((x) => x.ply === 21 && x.secs === 20));
  assert.ok(c.every((x) => x.ply > 10));
});

test("opening clock: seconds and share of the clock spent on the first 10 moves", () => {
  const o = openingClocks(games)[0];
  assert.equal(o.games, 10);
  assert.equal(o.openingSeconds, 30);
  assert.equal(o.openingShare, 17); // 30 of 180 seconds
  assert.equal(o.timeLosses, 0);
});

test("summary and insights compare long thinks with normal-speed moves", () => {
  const base = thinkCandidates(games, thinkThresholds(games), 200)[0];
  const j = (long: boolean, winLoss: number, opportunity: boolean, bestType: JudgedThink["bestType"]): JudgedThink => ({
    ...base, long, kind: "attack", winLoss, isBest: winLoss === 0, bestSan: bestType === "capture" ? "Nxe5" : "Re1",
    bestUci: "a1a2", bestLine: [], onlyMove: false, opportunity, bestType, lines: [], fine: 1,
  });
  const judged = [
    ...Array.from({ length: 6 }, () => j(true, 20, true, "capture")),
    ...Array.from({ length: 6 }, () => j(false, 0, true, "quiet")),
  ];
  const s = summarize(judged);
  assert.equal(s.stats.opportunity.long.good, 0);
  assert.equal(s.stats.opportunity.normal.good, 6);
  assert.equal(s.cct.capture, 6);
  const text = clockInsights({ version: 3, createdAt: 0, depth: 12, gamesScanned: 10, thresholds: {}, openings: [], ...s }).join(" ");
  assert.match(text, /long thinks found it 0% .* normal-speed moves 100%/);
  assert.match(text, /6 captures/);
});

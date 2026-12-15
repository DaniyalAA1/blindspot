import assert from "node:assert/strict";
import { test } from "node:test";
import { Chess } from "chess.js";
import { hangingPieces, isDarkSquare, pawnStructure, positionFacts } from "../src/lib/facts";
import { classify, winPercent } from "../src/lib/analyze";
import { openingFamily, openingFromEcoUrl, parseTimeControl, pliesFromPgn } from "../src/lib/pgn";

test("square colors", () => {
  assert.equal(isDarkSquare("a1"), true);
  assert.equal(isDarkSquare("h1"), false);
  assert.equal(isDarkSquare("d4"), true);
  assert.equal(isDarkSquare("e4"), false);
});

test("pawn structure: isolated, doubled, passed", () => {
  // White: a2, c2, c3, e5 ; Black: d7, h7
  const chess = new Chess("4k3/3p3p/8/4P3/8/2P5/P1P5/4K3 w - - 0 1");
  const w = pawnStructure(chess, "w");
  assert.deepEqual(w.isolated.sort(), ["a2", "c2", "c3", "e5"]);
  assert.deepEqual(w.doubled, ["c2"]);
  assert.ok(w.passed.includes("a2"));
  assert.ok(!w.passed.includes("e5"), "d7 pawn can still stop e5");
  const b = pawnStructure(chess, "b");
  assert.ok(b.passed.includes("h7"));
});

test("hanging pieces: undefended or attacked by cheaper piece", () => {
  // White knight on e5 attacked by black pawn on d6 (cheaper) -> hanging even if defended.
  const chess = new Chess("4k3/8/3p4/4N3/3P4/8/8/4K3 w - - 0 1");
  const h = hangingPieces(chess, "w");
  assert.deepEqual(h.map((x) => x.square), ["e5"]);
  // Defended pawn attacked by a knight is not hanging.
  const c2 = new Chess("4k3/8/8/4n3/3P4/2P5/8/4K3 w - - 0 1");
  assert.equal(hangingPieces(c2, "w").length, 0);
});

test("position facts: castled king shield and bishops", () => {
  const f = positionFacts("r1bq1rk1/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQ1RK1 w - - 6 5");
  assert.equal(f.w.castled, true);
  assert.equal(f.w.kingShield, 3);
  assert.deepEqual(f.w.bishops, { light: 1, dark: 1 });
  assert.equal(f.phase, "opening");
});

test("win% and classification thresholds", () => {
  assert.equal(Math.round(winPercent(0, null)), 50);
  assert.ok(winPercent(300, null) > 75);
  assert.equal(winPercent(null, 3), 100);
  assert.equal(classify(1, false, 20), "excellent");
  assert.equal(classify(7, false, 20), "inaccuracy");
  assert.equal(classify(12, false, 20), "mistake");
  assert.equal(classify(30, false, 20), "blunder");
  assert.equal(classify(30, false, 1), "forced");
});

test("opening names and families", () => {
  assert.equal(openingFromEcoUrl("https://www.chess.com/openings/Ruy-Lopez-Opening-Berlin-Defense...5.O-O-d6"), "Ruy Lopez Opening Berlin Defense");
  assert.equal(openingFromEcoUrl("https://www.chess.com/openings/Queens-Gambit-Accepted-4.e3"), "Queens Gambit Accepted");
  assert.equal(openingFamily("Vienna Game Max Lange Defense"), "Vienna Game");
  assert.equal(openingFamily("Sicilian Defense Najdorf Variation"), "Sicilian Defense");
});

test("PGN clocks become time spent per move", () => {
  const pgn = `[TimeControl "180+2"]\n\n1. e4 {[%clk 0:03:01]} 1... e5 {[%clk 0:02:55]} 2. Nf3 {[%clk 0:02:50]} 1-0`;
  const plies = pliesFromPgn(pgn);
  assert.equal(parseTimeControl("180+2")?.inc, 2);
  assert.equal(plies[0].timeSpent, 1); // 180 + 2 - 181
  assert.equal(plies[1].timeSpent, 7); // 180 + 2 - 175
  assert.equal(plies[2].timeSpent, 13); // 181 + 2 - 170
});

import { lineOutcome } from "../src/lib/facts";

test("a king walking to g1 in an endgame is not 'castling'", () => {
  const fen = "8/5k2/8/8/8/8/5PPP/5K2 w - - 0 40";
  const root = positionFacts(fen);
  const out = lineOutcome("played", fen, "w", ["f1g1", "f7e6", "g1f1"].slice(0, 2), undefined, root);
  assert.ok(!out.notes.some((n) => /castle/i.test(n)), out.notes.join("; "));
});

test("real castling is reported", () => {
  const fen = "r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1";
  const out = lineOutcome("best", fen, "w", ["e1g1", "e8c8"], undefined, positionFacts(fen));
  assert.ok(out.notes.includes("White castles"));
  assert.ok(out.notes.includes("Black castles"));
});

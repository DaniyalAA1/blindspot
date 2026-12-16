import assert from "node:assert/strict";
import { test } from "node:test";
import { maiaRating, normalizeCastle, parsePolicy } from "../src/lib/maia";

test("Maia model closest to the player's rating, within 1100-1900", () => {
  assert.equal(maiaRating(1126), 1100);
  assert.equal(maiaRating(1460), 1500);
  assert.equal(maiaRating(800), 1100);
  assert.equal(maiaRating(2400), 1900);
});

test("Lc0 policy lines parse into probabilities, castling made standard", () => {
  const fen = "r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4";
  const p = parsePolicy(fen, [
    "info string e1h1  (103 ) N:       0 (+ 0) (P: 16.97%) (WL:  -.-----) (D: -.---)",
    "info string d2d3  (288 ) N:       0 (+ 0) (P: 24.80%) (WL:  -.-----)",
    "info string node  (  28) N:       1 (+ 0) (P:  0.00%) (WL: -0.04698)",
  ]);
  assert.deepEqual(p, { e1g1: 0.1697, d2d3: 0.248 });
  // A rook going from h1 to... no: only a king on e1 is castling.
  assert.equal(normalizeCastle("4k3/8/8/8/8/8/8/4R2K w - - 0 1", "e1h1"), "e1h1");
});

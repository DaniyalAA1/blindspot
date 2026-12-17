import assert from "node:assert/strict";
import { test } from "node:test";
import { chesscomToLichess, lichessLevel } from "../src/lib/ratingScale";

test("chess.com blitz converts to the Lichess scale along the table", () => {
  assert.equal(chesscomToLichess(800), 1290);
  assert.equal(chesscomToLichess(1150), 1523); // between 1100 -> 1490 and 1200 -> 1555
  assert.equal(chesscomToLichess(2200), 2210); // the scales meet around 2200
});

test("outside the table it keeps the end slopes", () => {
  assert.equal(chesscomToLichess(400), 1020);
  assert.equal(chesscomToLichess(2500), 2405);
});

const games = (n: number, timeClass: string, rating: number, from = 0) =>
  Array.from({ length: n }, (_, i) => ({ endTime: from + i, timeClass, rating }));

test("a chess.com player's level uses recent blitz, converted", () => {
  const g = [...games(50, "blitz", 1100), ...games(50, "bullet", 700, 1000)];
  assert.equal(lichessLevel("someone", g), 1490);
});

test("a Lichess player's rating is already on the right scale", () => {
  assert.equal(lichessLevel("someone@lichess", games(30, "blitz", 1600)), 1600);
});

test("without enough blitz it falls back to rapid, and to 0 with no ratings", () => {
  assert.equal(lichessLevel("someone", [...games(3, "blitz", 1500), ...games(20, "rapid", 1000, 100)]), 1425);
  assert.equal(lichessLevel("someone", games(5, "blitz", 0)), 0);
});

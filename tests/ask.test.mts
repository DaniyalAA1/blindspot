import assert from "node:assert/strict";
import { test } from "node:test";
import { askKey, movesInQuestion, unverified } from "../src/lib/ask";

// Italian: 1.e4 e5 2.Nf3 Nc6 3.Bc4, Black to move
const ITALIAN = "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3";
// White to move with castling available and a b-pawn capture
const WHITE = "rnbqkbnr/ppp1pppp/8/8/2pP4/8/PP2PPPP/RNBQKBNR w KQkq - 0 3";

test("reads piece moves, pawn moves and captures that are legal here", () => {
  const r = movesInQuestion(ITALIAN, "Why not Nf6 or d6 here? What about Bc5?");
  assert.deepEqual(r.legal.map((m) => m.san), ["Nf6", "d6", "Bc5"]);
  assert.deepEqual(r.illegal, []);
});

test("lowercase piece letters are understood", () => {
  assert.deepEqual(movesInQuestion(ITALIAN, "why not nf6?").legal.map((m) => m.san), ["Nf6"]);
  assert.deepEqual(movesInQuestion(ITALIAN, "what about bc5").legal.map((m) => m.san), ["Bc5"]);
});

test("illegal piece moves are reported, plain squares are ignored", () => {
  const r = movesInQuestion(ITALIAN, "Is the pawn on e5 weak? Why not Qh4 or Ng5?");
  assert.deepEqual(r.legal.map((m) => m.san), ["Qh4"]);
  assert.deepEqual(r.illegal, ["Ng5"]);
});

test("a pawn capture on the b-file is not mistaken for a bishop", () => {
  const r = movesInQuestion("rnbqkbnr/pp2pppp/8/2pp4/1P6/8/P1PPPPPP/RNBQKBNR w KQkq - 0 3", "why not bxc5?");
  assert.deepEqual(r.legal.map((m) => m.san), ["bxc5"]);
});

test("castling, with letters or zeros, and no duplicates or more than three", () => {
  const castle = "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4";
  assert.deepEqual(movesInQuestion(castle, "O-O or 0-0?").legal.map((m) => m.san), ["O-O"]);
  assert.equal(movesInQuestion(WHITE, "e3, e4, Nc3, Nf3, a4?").legal.length, 3);
});

test("a coach sentence naming a move that wasn't checked is caught", () => {
  const known = new Set(["Ng4", "h3", "Bf5", "Nxf5"]);
  assert.deepEqual(unverified("Ng4 attacks, and after h3 you retreat.", known), []);
  assert.deepEqual(unverified("Bf5 hangs to Nxf5+, while Qd7 was safer.", known), ["Qd7"]);
});

test("the saved-answer key ignores case, spacing and end punctuation, but not the review", () => {
  assert.equal(askKey("g1", 24, 100, "Why not  h6?"), askKey("g1", 24, 100, "why not h6"));
  assert.notEqual(askKey("g1", 24, 100, "why not h6"), askKey("g1", 24, 200, "why not h6"));
});

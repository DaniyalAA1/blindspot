import assert from "node:assert/strict";
import { test } from "node:test";
import { convertGame } from "../src/lib/chesscom";
import { classifyTime, openingFamily, parseTimeControl } from "../src/lib/pgn";

const pgn = (moves: string, extra = "") =>
  `[Event "Live Chess"]\n[White "me"]\n[Black "opp"]\n[Result "1-0"]\n[ECO "C25"]\n[ECOUrl "https://www.chess.com/openings/Vienna-Game-2...Nf6"]\n[TimeControl "180+2"]\n${extra}\n${moves} 1-0`;
const base = (over: Record<string, unknown> = {}) => ({
  url: "https://www.chess.com/game/live/123", pgn: pgn("1. e4 {[%clk 0:03:01]} 1... e5 {[%clk 0:03:00]} 2. Nc3 {[%clk 0:02:59]} 2... Nf6 {[%clk 0:02:58]}"),
  time_control: "180+2", end_time: 1_800_000_000, rated: true, time_class: "blitz", rules: "chess", eco: "https://www.chess.com/openings/Vienna-Game-2...Nf6",
  white: { username: "Me", rating: 1400, result: "win" }, black: { username: "opp", rating: 1390, result: "resigned" }, ...over,
});

test("a normal live game converts with clocks and the opening name", () => {
  const g = convertGame(base() as never, "me")!;
  assert.equal(g.userColor, "w");
  assert.equal(g.userResult, "win");
  assert.equal(g.opening, "Vienna Game");
  assert.equal(g.plies.length, 4);
  assert.equal(g.plies[2].timeSpent, 4, "181 + 2 increment - 179");
});

test("variants are skipped: Chess960, crazyhouse, bughouse", () => {
  for (const rules of ["chess960", "crazyhouse", "bughouse", "kingofthehill", "threecheck"]) assert.equal(convertGame(base({ rules }) as never, "me"), null, rules);
});

test("games with no moves or no PGN are skipped, malformed PGN does not throw", () => {
  assert.equal(convertGame(base({ pgn: pgn("") }) as never, "me"), null);
  assert.equal(convertGame(base({ pgn: undefined }) as never, "me"), null);
  assert.equal(convertGame(base({ pgn: pgn("1. e4 e5 2. Ke3 Ke6 3. Qxh9") }) as never, "me"), null);
});

test("daily games: no time control parsed, no per-move time, still usable", () => {
  const g = convertGame(base({ time_control: "1/259200", time_class: "daily", pgn: pgn("1. e4 {[%clk 71:59:58]} 1... e5 {[%clk 71:59:40]}", '[TimeControl "1/259200"]') }) as never, "me")!;
  assert.equal(parseTimeControl(g.timeControl), null);
  assert.equal(g.plies[0].timeSpent, null);
  assert.equal(classifyTime("1/259200"), "daily");
});

test("missing ECO, missing or zero ratings, and a username that is neither player", () => {
  const g = convertGame(base({ eco: undefined, pgn: pgn("1. e4 e5").replace(/\[ECO[^\n]*\n/g, ""), white: { username: "me", result: "win" }, black: { username: "opp", result: "resigned" } }) as never, "me")!;
  assert.equal(g.opening, "Unknown opening");
  assert.equal(g.white.rating, 0, "missing rating becomes 0, not undefined");
  assert.equal(convertGame(base() as never, "someone-else")!.userColor, null);
});

test("a game from a custom starting position (SetUp/FEN) keeps that start", () => {
  const fen = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1";
  const g = convertGame(base({ pgn: pgn("1. e4 Kd7", `[SetUp "1"]\n[FEN "${fen}"]`) }) as never, "me")!;
  assert.equal(g.plies[0].fenBefore, fen);
});

test("abandoned before moving and timeout vs insufficient material results", () => {
  const g = convertGame(base({ white: { username: "me", rating: 1400, result: "abandoned" }, black: { username: "opp", rating: 1400, result: "win" } }) as never, "me")!;
  assert.equal(g.userResult, "loss");
  const d = convertGame(base({ white: { username: "me", rating: 1400, result: "timevsinsufficient" }, black: { username: "opp", rating: 1400, result: "timeout" } }) as never, "me")!;
  assert.equal(d.userResult, "draw");
  assert.equal(openingFamily("Unknown opening"), "Unknown opening");
});

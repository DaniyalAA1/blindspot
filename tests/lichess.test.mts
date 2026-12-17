import assert from "node:assert/strict";
import { test } from "node:test";
import { convertLichessGame, lichessGameId, lichessOpening, type LichessGame } from "../src/lib/lichess";
import { accountOf, playerKey, siteOf } from "../src/lib/players";
import { cleanUsername } from "../src/lib/http";
import { safe } from "../src/lib/store";
import { openingFamily, parseTimeControl } from "../src/lib/pgn";

const PGN = `[Event "Rated blitz game"]\n[Site "https://lichess.org/AbCd1234"]\n[White "MeHere"]\n[Black "opp"]\n[Result "1-0"]\n[TimeControl "180+2"]\n[ECO "C25"]\n[Opening "Vienna Game"]\n\n1. e4 { [%clk 0:03:00] } 1... e5 { [%clk 0:03:00] } 2. Nc3 { [%clk 0:02:58] } 2... Nf6 { [%clk 0:02:55] } 1-0`;
const base = (over: Partial<LichessGame> = {}): LichessGame => ({
  id: "AbCd1234", rated: true, variant: "standard", speed: "blitz", createdAt: 1_800_000_000_000, lastMoveAt: 1_800_000_300_000,
  status: "resign", winner: "white",
  players: { white: { user: { name: "MeHere", id: "mehere" }, rating: 1720 }, black: { user: { name: "opp", id: "opp" }, rating: 1700 } },
  opening: { eco: "C25", name: "Vienna Game" }, clock: { initial: 180, increment: 2 }, pgn: PGN, ...over,
});

test("a rated blitz game converts like a chess.com one", () => {
  const g = convertLichessGame(base(), "mehere")!;
  assert.equal(g.source, "lichess");
  assert.equal(g.userColor, "w");
  assert.equal(g.userResult, "win");
  assert.equal(g.black.result, "resigned");
  assert.equal(g.timeClass, "blitz");
  assert.deepEqual(parseTimeControl(g.timeControl), { base: 180, inc: 2 });
  assert.equal(g.plies[2].timeSpent, 4, "clocks are read from the PGN");
  assert.equal(g.endTime, 1_800_000_300);
  assert.equal(g.url, "https://lichess.org/AbCd1234");
  assert.equal(g.white.rating, 1720);
});

test("ids are lowercase but unique, and the url keeps the original id and side", () => {
  assert.equal(lichessGameId("AbCd1234"), "abcd1234-5");
  assert.notEqual(lichessGameId("abcd1234"), lichessGameId("ABCD1234"));
  const g = convertLichessGame(base(), "opp")!;
  assert.equal(g.url, "https://lichess.org/AbCd1234/black");
  assert.equal(g.id, g.id.toLowerCase());
});

test("variants, AI games, aborted and unfinished games are skipped", () => {
  assert.equal(convertLichessGame(base({ variant: "chess960" }), "mehere"), null);
  assert.equal(convertLichessGame(base({ variant: "fromPosition" }), "mehere"), null);
  assert.equal(convertLichessGame(base({ status: "aborted", winner: undefined }), "mehere"), null);
  assert.equal(convertLichessGame(base({ status: "started", winner: undefined }), "mehere"), null);
  assert.equal(convertLichessGame(base({ players: { white: { user: { name: "MeHere", id: "mehere" }, rating: 1720 }, black: { aiLevel: 3 } } }), "mehere"), null);
  assert.equal(convertLichessGame(base({ pgn: undefined }), "mehere"), null);
});

test("speeds map to time classes; correspondence becomes daily", () => {
  assert.equal(convertLichessGame(base({ speed: "ultraBullet" }), "mehere")!.timeClass, "bullet");
  assert.equal(convertLichessGame(base({ speed: "classical" }), "mehere")!.timeClass, "classical");
  const c = convertLichessGame(base({ speed: "correspondence", clock: undefined, daysPerTurn: 3 }), "mehere")!;
  assert.equal(c.timeClass, "daily");
  assert.equal(parseTimeControl(c.timeControl), null);
});

test("endings: timeout, abandon, and draws told apart from the final position", () => {
  const t = convertLichessGame(base({ status: "outoftime", winner: "black" }), "mehere")!;
  assert.equal(t.white.result, "timeout");
  assert.equal(t.userResult, "loss");
  assert.equal(convertLichessGame(base({ status: "timeout", winner: "black" }), "mehere")!.white.result, "abandoned");
  const draw = convertLichessGame(base({ status: "draw", winner: undefined, pgn: PGN.replace(/1-0/g, "1/2-1/2") }), "mehere")!;
  assert.equal(draw.white.result, "agreed");
  assert.equal(draw.userResult, "draw");
  const rep = "[Result \"1/2-1/2\"]\n\n1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8 1/2-1/2";
  assert.equal(convertLichessGame(base({ status: "draw", winner: undefined, pgn: rep }), "mehere")!.white.result, "repetition");
  assert.equal(convertLichessGame(base({ status: "outoftime", winner: undefined }), "mehere")!.userResult, "draw");
});

test("opening names follow chess.com's style so families group the same way", () => {
  assert.equal(lichessOpening("Queen's Gambit Declined: Exchange Variation, Positional Line"), "Queens Gambit Declined Exchange Variation Positional Line");
  assert.equal(openingFamily(lichessOpening("Sicilian Defense: Najdorf Variation")), "Sicilian Defense");
  assert.equal(lichessOpening(undefined), "Unknown opening");
});

test("player keys: a Lichess account never shares a key or folder with a chess.com one", () => {
  assert.equal(playerKey("Bob", "lichess"), "bob@lichess");
  assert.equal(siteOf("bob@lichess"), "lichess");
  assert.equal(siteOf("bob"), "chesscom");
  assert.equal(accountOf("bob@lichess"), "bob");
  assert.equal(cleanUsername("Bob@Lichess"), "bob@lichess");
  assert.equal(cleanUsername("bob@chess"), null);
  assert.equal(safe("bob@lichess"), "bob@lichess");
  assert.notEqual(safe("bob@lichess"), safe("boblichess"));
  assert.equal(safe("../x"), "x");
});

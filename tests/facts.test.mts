import assert from "node:assert/strict";
import { test } from "node:test";
import { Chess } from "chess.js";
import { checksAndCaptures, moveIdea, hangingPieces, isDarkSquare, kingPressure, pawnBreaks, positionKind, lineOutcome, pawnStructure, positionFacts, tacticsOfMove } from "../src/lib/facts";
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

const after = (fen: string, from: string, to: string) => {
  const chess = new Chess(fen);
  const mv = chess.move({ from, to });
  return tacticsOfMove(chess, mv.san, mv.to);
};

test("pin to the king: Bc5 pins the queen on e3 to the king on g1", () => {
  const notes = after("6k1/8/3b4/8/8/4Q3/8/6K1 b - - 0 1", "d6", "c5");
  assert.equal(notes.length, 1);
  assert.match(notes[0], /pins White's queen on e3 to the king on g1/);
});

test("relative pin: Bb5 pins the knight on c6 to the queen on d7", () => {
  const notes = after("7k/3q4/2n5/8/8/8/8/5BK1 w - - 0 1", "f1", "b5");
  assert.equal(notes.length, 1);
  assert.match(notes[0], /pins Black's knight on c6 to the queen on d7/);
});

test("skewer: Re1+ skewers the king on e5 to the queen on e8", () => {
  const notes = after("4q3/8/8/4k3/8/8/8/R6K w - - 0 1", "a1", "e1");
  assert.equal(notes.length, 1);
  assert.match(notes[0], /skewers Black's king on e5: when it moves, the queen on e8/);
});

test("fork: Nc7+ forks the king and the rook", () => {
  const notes = after("r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1", "d5", "c7");
  assert.equal(notes.length, 1);
  assert.match(notes[0], /forks the rook on a8 and the king on e8|forks the king on e8 and the rook on a8/);
});

test("quiet move creates no tactic notes", () => {
  assert.deepEqual(after("4k3/8/8/8/8/8/8/R3K3 w - - 0 1", "e1", "f2"), []);
});

test("line outcome names exactly what each side loses (queen for a bishop, not 'a rook')", () => {
  const fen = "6k1/8/1p1b4/8/8/4Q3/8/6K1 b - - 0 1";
  const root = positionFacts(fen);
  // From White's view: Black plays Bc5 pinning the queen, White takes, pawn recaptures.
  const out = lineOutcome("played", fen, "w", ["d6c5", "e3c5", "b6c5"], undefined, root);
  const text = out.notes.join("\n");
  assert.match(text, /pins White's queen on e3 to the king on g1/);
  assert.match(text, /White loses a queen; Black loses a bishop/);
  assert.match(text, /net −6/);
  assert.doesNotMatch(text, /about a rook/);
});

test("puzzle order: missed-and-due first, then new by cost, then solved-and-due", async () => {
  const { pickNextPuzzle } = await import("../src/lib/ui");
  const now = 1_000_000;
  const rec = (streak: number, due: number) => ({ attempts: 1, solved: streak, streak, lastSeen: 0, due });
  const m = (ply: number, winLoss: number, puzzle: ReturnType<typeof rec> | null) => ({ gameId: "g", ply, winLoss, puzzle });
  const solvedLater = m(1, 90, rec(2, now + 1000));
  const solvedDue = m(2, 80, rec(1, now - 10));
  const fresh = m(3, 30, null);
  const freshBig = m(4, 60, null);
  const missed = m(5, 10, rec(0, now - 5));
  const list = [solvedLater, solvedDue, fresh, freshBig, missed];
  assert.equal(pickNextPuzzle(list, undefined, now), missed);
  assert.equal(pickNextPuzzle(list, "g:5", now), freshBig);
  assert.equal(pickNextPuzzle([solvedLater, solvedDue], undefined, now), solvedDue);
  assert.equal(pickNextPuzzle([solvedLater], undefined, now), null);
});

test("pawn breaks: pushes that strike an enemy pawn", () => {
  // Vienna after 1.e4 e5 2.Nc3 Nf6: f2-f4 hits e5; d2-d4 hits e5 too.
  const fen = "rnbqkb1r/pppp1ppp/5n2/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 2 3";
  const w = pawnBreaks(fen, "w");
  assert.ok(w.includes("f2-f4"), w.join(","));
  assert.ok(w.includes("d2-d4"), w.join(","));
  assert.ok(!w.includes("a2-a4"));
  // Black: ...d5 hits e4 (...f5 is blocked by the knight on f6).
  const b = pawnBreaks(fen, "b");
  assert.ok(b.includes("d7-d5"), b.join(","));
  // The c-pawn is stuck behind the knight on c3.
  assert.ok(!w.some((x) => x.startsWith("c2")));
});

test("king pressure and position kind", () => {
  // White queen h5, bishop c4 and knight g5 all bear down on f7 next to the black king: an attack.
  const fen = "r1bqkb1r/pppp1ppp/2n2n2/4p1NQ/2B1P3/8/PPPP1PPP/RNB1K2R w KQkq - 0 1";
  const p = kingPressure(fen, "w");
  assert.ok(p.pieces >= 3, JSON.stringify(p));
  assert.equal(positionKind(fen), "attack");
  // Same position with Black to move: Black is the one defending.
  assert.equal(positionKind(fen.replace(" w ", " b ")), "defense");
  assert.equal(positionKind("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"), "quiet");
});

test("checks and captures for the side to move", () => {
  const fen = "r1bqkb1r/pppp1ppp/2n2n2/4p1NQ/2B1P3/8/PPPP1PPP/RNB1K2R w KQkq - 0 1";
  const { checks, captures } = checksAndCaptures(fen);
  assert.ok(checks.includes("Bxf7+") && checks.includes("Qxf7#"), checks.join(","));
  assert.ok(!checks.includes("Nxf7"), "a knight on f7 does not attack e8");
  assert.ok(captures.includes("Qxf7#") && captures.includes("Nxf7"), captures.join(","));
});

test("move idea: what a quiet move is for, from the board", () => {
  const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  assert.equal(moveIdea(start, "g1f3")?.kind, "develop");
  assert.equal(moveIdea(start, "e2e4")?.kind, "pawn");
  // Vienna: 3.f4 hits e5, a pawn break.
  const vienna = "rnbqkb1r/pppp1ppp/5n2/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 2 3";
  assert.equal(moveIdea(vienna, "f2f4")?.kind, "pawn-break");
  // Italian: castling.
  const italian = "r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4";
  assert.equal(moveIdea(italian, "e1g1")?.kind, "castle");
  // Equal trade, and a capture that wins material.
  assert.equal(moveIdea("4k3/8/8/3b4/8/5N2/8/4KB2 b - - 0 1", "d5f3")?.kind, "trade");
  assert.equal(moveIdea("4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1", "d1d5")?.kind, "capture");
  // A rook stuck on a1 going to the open file gains squares.
  const rook = "6k1/5ppp/8/8/8/8/PP3PPP/R5K1 w - - 0 1";
  const idea = moveIdea(rook, "a1e1");
  assert.ok(idea && ["improve", "restrict"].includes(idea.kind), JSON.stringify(idea));
  assert.equal(moveIdea(start, "e2e5"), null, "illegal moves have no idea");
});

test("concept facts: a pawn walls in its own bishop", async () => {
  const { conceptFacts, bishopReach } = await import("../src/lib/facts");
  const fen = "4k3/8/8/8/8/8/PBP2PPP/6K1 w - - 0 1";
  assert.equal(bishopReach(new Chess(fen), "b2").length, 9);
  const [c] = conceptFacts(fen, "c2c3", "g1h1");
  assert.equal(c?.id, "blocked-bishop");
  assert.match(c.text, /from seeing 9 squares to 3/);
  assert.deepEqual(conceptFacts(fen, "c2c3", "c2c3"), [], "nothing when the move was Stockfish's");
  assert.deepEqual(conceptFacts(fen, "c2c3", "b2a3").filter((x) => x.id === "blocked-bishop"), [], "the best move moves that bishop: no fair comparison");
});

test("concept facts: knight on the rim, early queen, same piece twice", async () => {
  const { conceptFacts } = await import("../src/lib/facts");
  const afterNc6 = "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3";
  const rim = conceptFacts(afterNc6, "f3h4", "f1b5");
  assert.ok(rim.some((c) => c.id === "knight-rim" && /\(5 squares\).*\(3 squares\)/.test(c.text)));
  const twice = conceptFacts(afterNc6, "f3g5", "f1c4");
  assert.deepEqual(twice.map((c) => c.id), ["same-piece-twice"]);
  const queen = conceptFacts("rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", "d1h5", "g1f3");
  assert.deepEqual(queen.map((c) => c.id), ["early-queen"]);
});

test("concept facts: king left in the center when castling was best", async () => {
  const { conceptFacts } = await import("../src/lib/facts");
  const fen = "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4";
  assert.ok(conceptFacts(fen, "a2a3", "e1g1").some((c) => c.id === "king-center"));
  assert.ok(conceptFacts(fen, "e1f1", "b5c6").some((c) => c.id === "king-center" && /gave up castling/.test(c.text)));
  assert.ok(!conceptFacts(fen, "a2a3", "b5c6").some((c) => c.id === "king-center"));
});

test("tacticMotif: mate, fork, discovered, pin, skewer, free piece", async () => {
  const { tacticMotif } = await import("../src/lib/facts");
  // Back-rank mate.
  assert.equal(tacticMotif("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", "a1a8")?.kind, "mate");
  // Knight fork of king and rook.
  assert.equal(tacticMotif("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1", "b5c7")?.kind, "fork");
  // Discovered check: the bishop on b2 looks at g7 once the knight leaves d4.
  assert.equal(tacticMotif("8/6k1/8/8/3N4/8/1B6/K7 w - - 0 1", "d4b5")?.kind, "discovered");
  // Pin: bishop pins the knight to the king.
  assert.equal(tacticMotif("4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1", "f1b5")?.kind, "pin");
  // Skewer: rook checks the king, queen behind it.
  assert.equal(tacticMotif("8/8/8/8/q3k3/8/8/6KR w - - 0 1", "h1h4")?.kind, "skewer");
  // Free piece: undefended knight.
  assert.equal(tacticMotif("4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1", "d1d5")?.kind, "free-piece");
  // Pinning a pawn is not a motif worth a drill.
  assert.equal(tacticMotif("4k3/8/8/3b4/8/8/6P1/4K2R b - - 0 1", "d5f3"), null);
  // A quiet move is no motif.
  assert.equal(tacticMotif("4k3/8/8/8/8/8/8/3RK3 w - - 0 1", "e1e2"), null);
});

test("tacticMotif: what to draw on the board", async () => {
  const { tacticMotif } = await import("../src/lib/facts");
  const fork = tacticMotif("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1", "b5c7")!;
  assert.equal(fork.tactic?.kind, "fork");
  assert.deepEqual([...fork.tactic!.squares].sort(), ["a8", "e8"]);
  const pin = tacticMotif("4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1", "f1b5")!;
  assert.equal(pin.tactic?.kind, "pin");
  assert.equal(pin.tactic?.attacker, "b5");
  assert.deepEqual(tacticMotif("8/6k1/8/8/3N4/8/1B6/K7 w - - 0 1", "d4b5")!.line, ["b2", "g7"]);
  assert.deepEqual(tacticMotif("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", "a1a8")!.line, ["a8", "g8"]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { gameFromPgn } from "../src/lib/pgn";
import {
  buildRepertoire, findLeaks, findTrouble, mainLine, pathsFromRoot, positionKey, scorePct, type NodeReport,
} from "../src/lib/openings";

function game(moves: string, result: "1-0" | "0-1" | "1/2-1/2", id: string) {
  const g = gameFromPgn(`[White "me"]\n[Black "opp"]\n[Result "${result}"]\n\n${moves} ${result}`, "me");
  g.id = id;
  g.opening = "Vienna Game";
  return g;
}

const games = [
  game("1. e4 e5 2. Nc3 Nf6 3. f4 d5", "1-0", "a"),
  game("1. e4 e5 2. Nc3 Nf6 3. f4 d5", "0-1", "b"),
  game("1. e4 e5 2. Nc3 Nc6 3. f4 exf4", "1-0", "c"),
  game("1. e4 e5 2. Nc3 Nc6 3. Bc4 Nf6", "1/2-1/2", "d"),
  // Transposition: 1.e4 Nc6 2.Nc3 e5 reaches the same position as 1.e4 e5 2.Nc3 Nc6.
  game("1. e4 Nc6 2. Nc3 e5 3. f4 exf4", "0-1", "e"),
];

test("repertoire: counts, results and transpositions", () => {
  const rep = buildRepertoire(games, "w", "Vienna Game");
  assert.equal(rep.games, 5);
  assert.equal(scorePct(rep), 50); // 2 wins, 1 draw, 2 losses
  const root = rep.nodes[rep.root];
  assert.equal(root.count, 5);
  assert.equal(root.moves[0].san, "e4");
  // After 1.e4 e5 2.Nc3 Nc6 / 1.e4 Nc6 2.Nc3 e5: one node, three games.
  const afterNc6 = positionKey("r1bqkbnr/pppp1ppp/2n5/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 2 3");
  assert.equal(rep.nodes[afterNc6].count, 3);
  const f4 = rep.nodes[afterNc6].moves.find((m) => m.san === "f4")!;
  assert.equal(f4.count, 2);
  assert.deepEqual(f4.recent.sort(), ["c", "e"]);
});

test("main line follows the most played moves", () => {
  const rep = buildRepertoire(games, "w", "Vienna Game");
  assert.deepEqual(mainLine(rep).map((m) => m.san).slice(0, 3), ["e4", "e5", "Nc3"]);
  const paths = pathsFromRoot(rep);
  assert.equal(paths[rep.root].length, 0);
});

test("leaks: costly frequent moves; playable ones go last", () => {
  const rep = buildRepertoire(games, "w", "Vienna Game");
  const paths = pathsFromRoot(rep);
  const afterNc6 = positionKey("r1bqkbnr/pppp1ppp/2n5/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 2 3");
  const reports: Record<string, NodeReport> = {
    [afterNc6]: {
      key: afterNc6, fen: rep.nodes[afterNc6].fen, ply: 4, count: 3, score: 50, evalCp: 30, mate: null,
      best: { san: "Nf3", uci: "g1f3", line: ["Nf3"] }, alternatives: [],
      verdicts: [
        { san: "f4", uci: "f2f4", count: 2, score: 50, winLoss: 12, classification: "mistake", isBest: false },
        { san: "Bc4", uci: "f1c4", count: 1, score: 50, winLoss: 20, classification: "blunder", isBest: false },
      ],
    },
  };
  const leaks = findLeaks(rep, reports, paths);
  assert.equal(leaks.length, 1, "a move played once is not a habit");
  assert.equal(leaks[0].san, "f4");
  assert.equal(leaks[0].cost, 24);
  assert.equal(leaks[0].practical, false, "12% off is a real leak even with fine results");
  reports[afterNc6].verdicts[0].winLoss = 6;
  assert.equal(findLeaks(rep, reports, paths)[0].practical, true, "a small slip with normal results is playable");
});

test("trouble replies: opponent moves after which the player scores worse", () => {
  // Make the ...Nf6 games mostly lost.
  const more = [...games, game("1. e4 e5 2. Nc3 Nf6 3. f4 d5", "0-1", "f"), game("1. e4 e5 2. Nc3 Nf6 3. f4 d5", "0-1", "g")];
  const rep = buildRepertoire(more, "w", "Vienna Game");
  const trouble = findTrouble(rep, {}, pathsFromRoot(rep));
  assert.ok(trouble.some((t) => t.san === "Nf6"), trouble.map((t) => t.san).join(","));
  assert.ok(trouble.every((t) => t.score < t.baseline));
});

test("coach guardrails: unknown moves, unknown breaks and advice against the engine are caught", async () => {
  const { coachProblems, knownMoves } = await import("../src/lib/openingCoach");
  const rep = buildRepertoire(games, "w", "Vienna Game");
  const key = rep.root;
  const report = {
    tree: rep, leaks: [], trouble: [],
    nodes: { [key]: { key, fen: rep.nodes[key].fen, ply: 0, count: 5, score: 50, evalCp: 30, mate: null, best: { san: "fxe5", uci: "f4e5", line: ["fxe5"] }, alternatives: [], verdicts: [] } },
    ideas: { breaksYou: ["f2-f4"], breaksThem: ["d7-d5"], enginePlan: [] },
  } as unknown as Parameters<typeof coachProblems>[1];
  const known = knownMoves(report);
  assert.deepEqual(coachProblems("Play f2-f4 and then Nc3.", report, known), []);
  assert.deepEqual(coachProblems("Play Qf1 to defend.", report, known), ["Qf1"]);
  assert.deepEqual(coachProblems("Push f4-f5 at once.", report, known), ["f4-f5"]);
  assert.ok(coachProblems("Avoid fxe5 here.", report, known).includes("avoid fxe5"));
});

test("repertoire hits: a game that repeats a known leak, or avoids it", async () => {
  const { repertoireHits } = await import("../src/lib/openings");
  const rep = buildRepertoire(games, "w", "Vienna Game");
  const afterNc6 = positionKey("r1bqkbnr/pppp1ppp/2n5/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 2 3");
  const leak = {
    key: afterNc6, fen: rep.nodes[afterNc6].fen, path: [], san: "f4", uci: "f2f4", count: 2, share: 67, winLoss: 12,
    classification: "mistake" as const, cost: 24, practical: false, scoreAfter: 50, bestSan: "Nf3", bestUci: "g1f3", bestLine: [], recent: [],
  };
  const reports = [{ color: "w" as const, family: "Vienna Game", leaks: [leak] }];
  // Game "c" plays 3.f4 after 2...Nc6: a repeat. Game "e" reaches it by transposition and also plays f4.
  const hits = repertoireHits(games[2], reports);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].kind, "leak");
  assert.equal(hits[0].ply, 5);
  assert.equal(repertoireHits(games[4], reports)[0]?.kind, "leak");
  // Game "d" plays 3.Bc4 there instead: the habit was avoided.
  assert.equal(repertoireHits(games[3], reports)[0]?.kind, "avoided");
  // Practical (playable) leaks are not flagged.
  assert.equal(repertoireHits(games[2], [{ ...reports[0], leaks: [{ ...leak, practical: true }] }]).length, 0);
});

test("leak trends: recent repeats versus avoids", async () => {
  const { leakTrends } = await import("../src/lib/openings");
  const rep = buildRepertoire(games, "w", "Vienna Game");
  const afterNc6 = positionKey("r1bqkbnr/pppp1ppp/2n5/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 2 3");
  const leak = { key: afterNc6, uci: "f2f4", practical: false } as Parameters<typeof leakTrends>[1]["leaks"][number];
  const now = Date.now();
  const dated = games.map((g, i) => ({ ...g, endTime: Math.floor(now / 1000) - (i === 3 ? 90 : 1) * 86_400 })); // game "d" is old
  const t = leakTrends(dated, { color: "w", family: "Vienna Game", leaks: [leak] }, 30, now).get(afterNc6 + "f2f4")!;
  assert.equal(t.faced, 2, "games c and e reach it recently; d is too old");
  assert.equal(t.repeated, 2);
  void rep;
});

test("leak history: faced and repeated per calendar month", async () => {
  const { leakHistory } = await import("../src/lib/openings");
  const afterNc6 = positionKey("r1bqkbnr/pppp1ppp/2n5/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 2 3");
  const leak = { key: afterNc6, uci: "f2f4", practical: false } as Parameters<typeof leakHistory>[1]["leaks"][number];
  const now = Date.UTC(2026, 11, 16);
  const at = (y: number, m: number) => Math.floor(Date.UTC(y, m, 10) / 1000);
  // c and e repeat f4 (one in Dec, one in Nov), d avoids it in Nov, and one game is older than the window.
  const dated = games.map((g, i) => ({ ...g, endTime: [at(2026, 11), at(2026, 11), at(2026, 11), at(2026, 10), at(2026, 10)][i] ?? at(2024, 0) }));
  const h = leakHistory([...dated, { ...dated[2], endTime: at(2024, 0) }], { color: "w", leaks: [leak] }, 12, now)[afterNc6 + "f2f4"];
  assert.equal(h.length, 12);
  assert.equal(h[11].month, "2026-12");
  assert.equal(h[0].month, "2026-01");
  assert.deepEqual(h[10], { month: "2026-11", faced: 2, repeated: 1 });
  assert.deepEqual(h[11], { month: "2026-12", faced: 1, repeated: 1 });
  assert.equal(h.slice(0, 10).reduce((n, m) => n + m.faced, 0), 0, "the 2024 game is outside the window");
});

test("leak trends and history: two habits at the same position are each counted", async () => {
  const { leakTrends, leakHistory } = await import("../src/lib/openings");
  const afterNc6 = positionKey("r1bqkbnr/pppp1ppp/2n5/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 2 3");
  type L = Parameters<typeof leakTrends>[1]["leaks"][number];
  const f4 = { key: afterNc6, uci: "f2f4", practical: false } as L;
  const bc4 = { key: afterNc6, uci: "f1c4", practical: false } as L;
  const now = Date.UTC(2026, 11, 16);
  const dated = games.map((g) => ({ ...g, endTime: Math.floor(now / 1000) - 86_400 }));
  const t = leakTrends(dated, { color: "w", family: "Vienna Game", leaks: [f4, bc4] }, 30, now);
  assert.deepEqual(t.get(afterNc6 + "f2f4"), { faced: 3, repeated: 2, days: 30 });
  assert.deepEqual(t.get(afterNc6 + "f1c4"), { faced: 3, repeated: 1, days: 30 });
  const h = leakHistory(dated, { color: "w", leaks: [f4, bc4] }, 12, now);
  assert.deepEqual(h[afterNc6 + "f2f4"][11], { month: "2026-12", faced: 3, repeated: 2 });
  assert.deepEqual(h[afterNc6 + "f1c4"][11], { month: "2026-12", faced: 3, repeated: 1 });
});

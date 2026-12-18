import assert from "node:assert/strict";
import { test } from "node:test";
import { deckOrder, deckScore, deckStats, endgameKind, mixDecks, rankDecks, type DeckInput, type DrillCard } from "../src/lib/drills";
import type { TrainItem } from "../src/lib/training";

const NOW = Date.UTC(2026, 11, 17);
const DAY = 86_400;
const nowSec = NOW / 1000;

function card(id: string, cost: number, daysAgo: number, puzzle: TrainItem["puzzle"] = null): DrillCard {
  return {
    endTime: nowSec - daysAgo * DAY,
    item: { id, puzzleKey: id, source: "blindspot", fen: "8/8/8/8/8/8/8/K6k w - - 0 1", color: "w", title: id, context: "", cost, timeLimit: null, gameHref: null, puzzle, goodUcis: [], learnable: null },
  };
}
const deck = (id: string, cards: DrillCard[], category: DeckInput["category"] = "tactics"): DeckInput =>
  ({ id, category, title: id, icon: "", blurb: "", hint: "", cards });

test("deck stats: points, recency-weighted stake, due, mastery", () => {
  const solvedTwice = { attempts: 2, solved: 2, streak: 2, lastSeen: NOW, due: NOW + 7 * DAY * 1000 };
  const missed = { attempts: 1, solved: 0, streak: 0, lastSeen: NOW, due: NOW - 1 };
  const s = deckStats([card("a", 20, 0), card("b", 20, 182, solvedTwice), card("c", 10, 30, missed)], NOW, 182);
  assert.equal(s.positions, 3);
  assert.equal(s.points, 0.5);
  assert.ok(Math.abs(s.stake - (0.2 + 0.1 + 0.1 * 0.5 ** (30 / 182))) < 1e-9);
  assert.equal(s.due, 2); // "a" is new, "c" is due; "b" is scheduled later
  assert.equal(s.fresh, 1);
  assert.equal(s.mastered, 1);
  assert.equal(s.recent, 2);
});

test("deck score: mastery and nothing-due lower it, but never to zero", () => {
  const base = deckStats([card("a", 30, 0), card("b", 30, 0)], NOW);
  const later = { attempts: 3, solved: 3, streak: 3, lastSeen: NOW, due: NOW + 1e9 };
  const done = deckStats([card("a", 30, 0, later), card("b", 30, 0, later)], NOW);
  assert.ok(deckScore(base) > deckScore(done));
  assert.ok(deckScore(done) > 0);
});

test("rankDecks: recent costly deck beats a bigger old one; tiny decks are dropped", () => {
  const recent = deck("recent", [card("a", 30, 5), card("b", 30, 10), card("c", 30, 20)]);
  const old = deck("old", [card("d", 30, 900), card("e", 30, 900), card("f", 30, 900), card("g", 30, 900)]);
  const tiny = deck("tiny", [card("h", 90, 0), card("i", 90, 0)]);
  const ranked = rankDecks([old, recent, tiny], { now: NOW, halfLife: 182 });
  assert.deepEqual(ranked.map((d) => d.id), ["recent", "old"]);
  assert.ok(ranked[0].preview);
});

test("deckOrder: missed-and-due first, then new by recency x cost; scheduled ones left out", () => {
  const missed = { attempts: 1, solved: 0, streak: 0, lastSeen: NOW, due: NOW - 1 };
  const later = { attempts: 1, solved: 1, streak: 1, lastSeen: NOW, due: NOW + 1e9 };
  const order = deckOrder([card("oldBig", 40, 730), card("newSmall", 15, 1), card("miss", 5, 300, missed), card("later", 90, 0, later)], NOW, 182);
  assert.deepEqual(order.map((i) => i.id), ["miss", "newSmall", "oldBig"]);
  assert.equal(order[1].cost, 15, "original items are returned, not the scaled copies");
});

test("mixDecks: shares slots by score, no duplicates, interleaved", () => {
  const items = (p: string, n: number) => Array.from({ length: n }, (_, i) => card(`${p}${i}`, 10, 0).item);
  const shared = card("shared", 10, 0).item;
  const out = mixDecks([
    { id: "A", score: 3, items: [shared, ...items("a", 10)] },
    { id: "B", score: 1, items: [shared, ...items("b", 10)] },
  ], 8);
  assert.equal(out.length, 8);
  assert.equal(new Set(out.map((o) => o.item.id)).size, 8);
  assert.equal(out.filter((o) => o.deck === "A").length, 6);
  assert.ok(out.findIndex((o) => o.deck === "B") < 4, "B is spread through the session, not left at the end");
});

test("endgameKind", () => {
  assert.equal(endgameKind("8/5k2/8/8/8/8/4PK2/8 w - - 0 1"), "pawn");
  assert.equal(endgameKind("8/5k2/8/8/8/8/r3PK2/R7 w - - 0 1"), "rook");
  assert.equal(endgameKind("8/5k2/8/2n5/8/8/4PK2/2B5 w - - 0 1"), "minor");
  assert.equal(endgameKind("8/5k2/8/2q5/8/8/4PK2/2Q5 w - - 0 1"), "queen");
  assert.equal(endgameKind("8/5k2/8/2n5/8/8/r3PK2/2R5 w - - 0 1"), "rook-minor");
  assert.equal(endgameKind("8/5k2/8/2q5/8/8/r3PK2/2Q5 w - - 0 1"), "queen-plus");
});

test("undated cards weight the stake but stay out of recent counts", () => {
  const s = deckStats([card("a", 20, 10), { ...card("b", 30, 10), dated: false }], NOW);
  assert.equal(s.recent, 1);
  assert.equal(s.recentPoints, 0.2);
  assert.ok(s.stake > 0.45);
});

test("rankDecks: a deck with nothing in the last 90 days is dormant once the player has recent games", () => {
  const old = deck("old", [card("a", 60, 200), card("b", 60, 200), card("c", 60, 200)]);
  const now = deck("now", [card("d", 20, 5), card("e", 20, 5), card("f", 20, 5)]);
  assert.equal(rankDecks([old, now], { now: NOW, halfLife: 182 })[0].id, "old");
  const ranked = rankDecks([old, now], { now: NOW, halfLife: 182, recentGames: 50 });
  assert.deepEqual(ranked.map((d) => [d.id, d.dormant]), [["now", false], ["old", true]]);
});

test("topDecks: one per category, skipping decks with nothing due", async () => {
  const { topDecks } = await import("../src/lib/drills");
  const d = (id: string, category: DeckInput["category"], score: number, due = 5) => ({ id, category, score, stats: { due } });
  const out = topDecks([d("a", "tactics", 9), d("b", "tactics", 8), d("c", "openings", 7, 0), d("e", "endgame", 6), d("f", "openings", 5), d("g", "clock", 4)]);
  assert.deepEqual(out.map((x) => x.id), ["a", "e", "f"]);
});

test("weekly plan: Monday week, rotation, last week's decks at half weight", async () => {
  const { weekOf, pickWeekDecks, dayDeck, nextPlans } = await import("../src/lib/drills");
  // Local time. 2026-12-17 is a Thursday; its week starts Monday 2026-12-14. A Sunday belongs to the week before it.
  assert.equal(weekOf(new Date(2026, 11, 17, 12).getTime()), "2026-12-14");
  assert.equal(weekOf(new Date(2026, 11, 20, 12).getTime()), "2026-12-14");
  assert.equal(weekOf(new Date(2026, 11, 21, 1).getTime()), "2026-12-21");
  const d = (id: string, category: "tactics" | "defense" | "endgame" | "openings", score: number) => ({ id, category, score, stats: { due: 5 } });
  const ranked = [d("a", "tactics", 10), d("b", "defense", 8), d("c", "endgame", 6), d("e", "openings", 5)];
  assert.deepEqual(pickWeekDecks(ranked), ["a", "b", "c"]);
  // b and c were last week's: e (5) now beats c (3), while a stays on top since it wasn't drilled.
  assert.deepEqual(pickWeekDecks(ranked, ["b", "c"]), ["a", "e", "b"]);
  const plan = { week: "2026-12-14", decks: ["a", "b", "c"] };
  assert.equal(dayDeck(plan, new Date(2026, 11, 14, 12).getTime()), "a"); // Monday
  assert.equal(dayDeck(plan, new Date(2026, 11, 17, 12).getTime()), "a"); // Thursday: second round
  assert.equal(dayDeck(plan, new Date(2026, 11, 19, 12).getTime()), "c"); // Saturday
  assert.equal(dayDeck(plan, new Date(2026, 11, 20, 12).getTime()), "mix"); // Sunday
  // The week's plan stays put; a new week is planned once.
  const now = new Date(2026, 11, 17, 12).getTime();
  assert.equal(nextPlans([plan], ranked, now).length, 1);
  const next = nextPlans([plan], ranked, new Date(2026, 11, 22, 12).getTime());
  assert.deepEqual(next.at(-1), { week: "2026-12-21", decks: ["a", "e", "b"] });
  // No decks (a new player): no plan, and the same history back so nothing is written.
  const empty: { week: string; decks: string[] }[] = [];
  assert.equal(nextPlans(empty, [], now), empty);
  // A deck that disappeared (mastered away) forces a re-plan.
  assert.deepEqual(nextPlans([{ week: "2026-12-14", decks: ["a", "zz"] }], ranked, now).at(-1)!.decks, ["a", "b", "c"]);
});

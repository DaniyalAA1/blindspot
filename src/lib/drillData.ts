// Builds the player's drill decks from everything they've analyzed (server only). Stockfish decided every
// best move; facts.ts names the motif or idea; drills.ts ranks the decks.
import { CONCEPTS, primaryConcept, type ConceptKey } from "./concepts";
import { CATEGORIES, dayDeck, localDay, weekDayStart, nextPlans, weekOf, WEEK_TARGET, PER_DAY, type WeekPlan, topDecks, deckOrder, endgameKind, type EndgameKind, mixDecks, rankDecks, type Deck, type DeckInput, type DrillCard, type DrillCategory } from "./drills";
import { tacticMotif, type MotifKind } from "./facts";
import { factsFor } from "./lessonData";
import { loadMoments, type MomentPuzzle } from "./moments";
import { openingFamily } from "./pgn";
import { trendOf, type Trend } from "./progress";
import { getProfile } from "./profile";
import { siteOf } from "./players";
import { listAnalyzedIds, loadDrillPlans, saveDrillPlans, loadDrillTags, loadGameMap, loadTrainingLog, saveDrillTags } from "./store";
import { scorePct } from "./openings";
import { attachLearnability, trainingPools } from "./trainPools";
import type { LogEntry, TrainItem } from "./training";

const num = (moveNumber: number, color: "w" | "b", san: string) => `${moveNumber}${color === "w" ? "." : "..."}${san}`;
const sideName = (c: "w" | "b") => (c === "w" ? "White" : "Black");

const MOTIFS: Record<MotifKind, { title: string; icon: string; blurb: string; hint: string }> = {
  mate: { title: "Missed mates", icon: "♚", blurb: "Checkmates that were on the board", hint: "There is a forced win of the king. Look at every check first." },
  fork: { title: "Missed forks", icon: "🍴", blurb: "One move that attacked two things at once", hint: "Find a square where one piece hits two targets." },
  discovered: { title: "Discovered attacks", icon: "🔦", blurb: "Moving one piece to unleash another behind it", hint: "Which of your pieces is blocking another one's line?" },
  pin: { title: "Missed pins", icon: "📌", blurb: "Pinning a piece to something more valuable", hint: "Line a bishop, rook or queen up with two of their pieces." },
  skewer: { title: "Missed skewers", icon: "🍢", blurb: "Attacking a big piece so the one behind it falls", hint: "Attack the valuable piece in front; take what's behind it." },
  "free-piece": { title: "Free material left on the board", icon: "🎁", blurb: "Undefended or under-protected pieces you didn't take", hint: "Count attackers and defenders of every enemy piece. Is one simply hanging?" },
  check: { title: "Checks that win", icon: "✚", blurb: "A check that forced a winning sequence", hint: "Look at every check, even the ones that look silly." },
};

// Tactics the player's move allowed: the motif of Stockfish's best reply to the game move.
const ALLOWED: Record<MotifKind, { title: string; blurb: string; hint: string }> = {
  mate: { title: "Walked into mate", blurb: "Moves that allowed a checkmate", hint: "Before you move: what are all their checks after it?" },
  fork: { title: "Allowed forks", blurb: "Moves that let them hit two things at once", hint: "Before you move: can one of their pieces land on a square that hits two of yours?" },
  discovered: { title: "Allowed discovered attacks", blurb: "Moves that let a hidden piece of theirs strike", hint: "Before you move: which of their pieces is hiding behind another one?" },
  pin: { title: "Walked into pins", blurb: "Moves that put two of your pieces on one line", hint: "Before you move: are two of your pieces on the same line as their bishop, rook or queen?" },
  skewer: { title: "Walked into skewers", blurb: "Moves that lined up a big piece in front of another", hint: "Before you move: is your king or queen in front of another piece on an open line?" },
  "free-piece": { title: "Left material hanging", blurb: "Moves that left a piece they could simply take", hint: "Before you move: after it, is every one of your pieces defended enough?" },
  check: { title: "Allowed a winning check", blurb: "Moves that let a check win something", hint: "Before you move: what are all their checks after it?" },
};

const DEFENSE: ConceptKey[] = ["loose-pieces", "ignored-threat", "blunder-check"];
const POSITIONAL: ConceptKey[] = ["king-center", "early-queen", "same-piece-twice", "blocked-bishop", "knight-rim", "king-shelter", "development", "trades", "piece-activity", "pawn-moves", "center", "color-complex"];
const CONCEPT_CATEGORY = (k: ConceptKey): DrillCategory | null =>
  DEFENSE.includes(k) ? "defense" : POSITIONAL.includes(k) ? "positional" : k === "what-changed" ? "tactics" : null;

const ENDGAMES: Record<EndgameKind, { title: string; icon: string; hint: string }> = {
  pawn: { title: "King and pawn endings", icon: "♙", hint: "Count squares and tempi: opposition, the square of the pawn, an active king." },
  rook: { title: "Rook endings", icon: "♜", hint: "Active rook, rook behind passed pawns, cut the king off." },
  minor: { title: "Bishop and knight endings", icon: "♝", hint: "King to the centre, pawns on the right colour, make a passed pawn." },
  queen: { title: "Queen endings", icon: "♛", hint: "Checks and king safety first; watch for perpetual." },
  "rook-minor": { title: "Rook and minor piece endings", icon: "♖", hint: "Activate the king and rook, make a passed pawn, trade pieces when ahead." },
  "queen-plus": { title: "Endings with queens and more", icon: "♔", hint: "King safety still matters: checks first, then activate the king, push passed pawns." },
};

/** Pieces on the board other than kings and pawns: "endgame" drills want real endings. */
const endgamePieces = (fen: string) => [...fen.split(" ")[0]].filter((c) => "qrbnQRBN".includes(c)).length;

// Concept and motif only depend on the position and the two moves: computed once per mistake and kept
// in data/<user>/drill-tags.json (thousands of reviews take ~8 s to classify from scratch).
const TAGS_VERSION = 3; // bump when tacticMotif, conceptFacts or primaryConcept change what they return
type Tag = { c: ConceptKey | null; m: MotifKind | null; a?: MotifKind | null }; // a: the motif the game move allowed
const tagCache: Map<string, Record<string, Tag>> =
  ((globalThis as { __blindspotDrillTags?: Map<string, Record<string, Tag>> }).__blindspotDrillTags ??= new Map());

function classify(m: MomentPuzzle): Tag {
  let motif: MotifKind | null = null;
  try { motif = tacticMotif(m.fen, m.bestUci!)?.kind ?? null; } catch { motif = null; }
  // A forced mate Stockfish found further down the line is still a missed mate.
  if (motif !== "mate" && m.tags.includes("missed-mate")) motif = "mate";
  let allowed: MotifKind | null = null;
  try { allowed = m.afterFen && m.replyUci ? tacticMotif(m.afterFen, m.replyUci)?.kind ?? null : null; } catch { allowed = null; }
  return { c: primaryConcept(m.tags, factsFor(m).map((c) => c.id)), m: motif, a: allowed };
}

async function tagsFor(username: string, ms: MomentPuzzle[]): Promise<Map<MomentPuzzle, Tag>> {
  const k = `${username.toLowerCase()}|${TAGS_VERSION}`;
  let tags = tagCache.get(k);
  if (!tags) {
    const saved = await loadDrillTags<Tag>(username);
    tags = saved?.v === TAGS_VERSION ? saved.tags : {};
    tagCache.set(k, tags);
  }
  let added = 0;
  const out = new Map<MomentPuzzle, Tag>();
  for (const m of ms) {
    const key = `${m.gameId}:${m.ply}:${m.bestUci}:${m.replyUci ?? ""}`;
    if (!tags[key]) { tags[key] = classify(m); added++; }
    out.set(m, tags[key]);
  }
  if (added) await saveDrillTags(username, { v: TAGS_VERSION, tags });
  return out;
}

function momentItem(username: string, m: MomentPuzzle, label: string, hint: string): TrainItem {
  const u = encodeURIComponent(username);
  return {
    id: `m:${m.gameId}:${m.ply}`,
    puzzleKey: `${m.gameId}:${m.ply}`,
    source: "blindspot",
    fen: m.fen,
    color: m.color,
    title: `${label} · vs ${m.opponent}`,
    context: `In the game you played ${num(m.moveNumber, m.color, m.san)} and gave up ${m.winLoss}% win chance. ${hint}`,
    cost: m.winLoss,
    timeLimit: null,
    gameHref: `/review/${u}/${m.gameId}?ply=${m.ply}`,
    puzzle: m.puzzle,
    goodUcis: m.bestUci ? [m.bestUci] : [],
    learnable: null,
    playedUci: m.uci,
    replyUci: m.replyUci ?? undefined,
  };
}

/** Every deck the player's data supports, before ranking. */
export async function deckInputs(username: string): Promise<DeckInput[]> {
  const u = encodeURIComponent(username);
  const [moments, pools, profile] = await Promise.all([loadMoments(username), trainingPools(username), getProfile(username)]);
  const usable = moments.filter((m) => m.winLoss >= 7 && m.bestUci);
  const tags = await tagsFor(username, usable);
  const decks = new Map<string, DeckInput>();
  const add = (d: Omit<DeckInput, "cards">, card: DrillCard) => {
    const deck = decks.get(d.id) ?? decks.set(d.id, { ...d, cards: [] }).get(d.id)!;
    deck.cards.push(card);
  };

  for (const m of usable) {
    // Tactics: Stockfish's move was a tactic the player didn't play.
    const { m: motif, c: concept } = tags.get(m)!;
    if (motif && m.winLoss >= 10) {
      const t = MOTIFS[motif];
      add({ id: `tac:${motif}`, category: "tactics", title: t.title, icon: t.icon, blurb: t.blurb, hint: t.hint, href: `/lessons/${u}` },
        { item: momentItem(username, m, t.title, t.hint), endTime: m.endTime });
    }

    // Defence: the game move allowed a tactic. The drill is to find a move that doesn't.
    const allowed = tags.get(m)!.a;
    if (allowed && m.winLoss >= 10) {
      const t = ALLOWED[allowed];
      add({ id: `alw:${allowed}`, category: "defense", title: t.title, icon: "🛡", blurb: t.blurb, hint: t.hint, href: `/lessons/${u}` },
        { item: momentItem(username, m, t.title, t.hint), endTime: m.endTime });
    }

    const category = concept ? CONCEPT_CATEGORY(concept) : null;
    if (concept && category) {
      // A missed fork filed under "punish the mistake" is already in its motif deck.
      if (!(motif && concept === "what-changed")) {
        const c = CONCEPTS[concept];
        const hint = c.ask[0];
        add({ id: `con:${concept}`, category, title: c.title, icon: c.icon, blurb: c.principle, hint, href: `/lessons/${u}` },
          { item: momentItem(username, m, c.title, hint), endTime: m.endTime });
      }
    }
    if (concept === "clock") {
      const c = CONCEPTS.clock;
      add({ id: "clk:pressure", category: "clock", title: "Moves under time pressure", icon: "⌛", blurb: "Mistakes made short of time or after rushing", hint: c.ask[0], href: `/clock/${u}` },
        { item: momentItem(username, m, "Under time pressure", c.ask[0]), endTime: m.endTime });
    }

    // Openings: early mistakes, grouped by the opening and the colour they had.
    const family = openingFamily(m.opening);
    if ((m.phase === "opening" || m.moveNumber <= 12) && family !== "Unknown opening") {
      const hint = "Early in your opening: develop, fight for the centre, and check what their last move threatens.";
      add({ id: `op:${m.color}:${family}`, category: "openings", title: `${family} as ${sideName(m.color)}`, icon: m.color === "w" ? "♘" : "♞",
        blurb: `Early mistakes and habits in your ${family} games`, hint, href: `/openings/${u}?color=${m.color}&opening=${encodeURIComponent(family)}` },
      { item: momentItem(username, m, family, hint), endTime: m.endTime });
    }

    if (m.phase === "endgame" && endgamePieces(m.fen) <= 6) {
      const kind = endgameKind(m.fen);
      const e = ENDGAMES[kind];
      add({ id: `end:${kind}`, category: "endgame", title: e.title, icon: e.icon, blurb: `Mistakes in ${e.title.toLowerCase()} you reached`, hint: e.hint },
        { item: momentItem(username, m, e.title, e.hint), endTime: m.endTime });
    }
  }

  // Opening habits from the opening lab join their opening's deck. A habit still played this month counts
  // as current; one the player stopped playing is treated as a year old.
  const nowSec = Date.now() / 1000;
  for (const item of pools.opening) {
    const q = new URLSearchParams((item.gameHref ?? "").split("?")[1] ?? "");
    const col = q.get("color") === "b" ? "b" : "w";
    const fam = q.get("opening");
    if (!fam) continue;
    add({ id: `op:${col}:${fam}`, category: "openings", title: `${fam} as ${sideName(col)}`, icon: col === "w" ? "♘" : "♞",
      blurb: `Early mistakes and habits in your ${fam} games`, hint: "Your usual move here costs you. What does Stockfish prefer?", href: item.gameHref ?? undefined },
    { item, endTime: nowSec - (item.puzzle?.streak ? 180 : 30) * 86_400, dated: false });
  }

  const clockAge = (it: TrainItem) => nowSec - 60 * 86_400 * (it.puzzle?.streak ? 2 : 1); // clock report covers recent games
  for (const item of pools.clock) {
    add({ id: "clk:fast", category: "clock", title: "Spot it fast", icon: "⚡", blurb: "Strong moves you thought about for a long time and still missed", hint: "Beat your old think time: checks, captures, threats first.", href: `/clock/${u}` },
      { item, endTime: clockAge(item), dated: false });
  }
  for (const item of pools.quiet) {
    add({ id: "pos:plan", category: "positional", title: "Pick a plan", icon: "🧭", blurb: "Quiet positions where you spent long and chose a weaker plan", hint: "No tactics here: which move improves your worst piece or fixes a weakness?", href: `/clock/${u}` },
      { item, endTime: clockAge(item), dated: false });
  }
  // Openings: only the ones the player actually plays (10+ games).
  const played = new Set(profile.openings.filter((o) => o.games >= 10).map((o) => `op:${o.color}:${o.name}`));
  return [...decks.values()].filter((d) => d.category !== "openings" || played.has(d.id));
}

export interface DrillsOverview {
  decks: (Deck & {
    trend: { status: Trend; recentRate: number; earlierRate: number } | null;
    practice: { n: number; solved: number }; // first tries in the last 30 days
    opening: { games: number; score: number } | null; // for opening decks: games and score in that opening
  })[];
  categories: { key: DrillCategory; title: string; icon: string; blurb: string; score: number; decks: number }[];
  totals: { positions: number; due: number; mastered: number };
  top: string[]; // deck ids of "your top 3 weaknesses"
  reviewedGames: number;
  recentGames: number; // reviewed games from the last 90 days: "points per 100 games lately"
  week: WeekView | null;
}

export interface WeekView {
  week: string; // Monday, YYYY-MM-DD
  today: string; // deck id, or "mix" on Sundays
  perDay: number;
  decks: { id: string; done: number; solved: number; target: number }[]; // first tries this week per deck
  days: { date: string; deck: string; n: number }[]; // Mon..Sun: the slot and first tries that day
}

/** This week's plan, made on the first visit of the week and kept (data/<user>/drill-plan.json). */
async function weekPlan<T extends { id: string; category: DrillCategory; score: number; stats: { due: number } }>(username: string, ranked: T[]): Promise<WeekPlan | null> {
  const history = await loadDrillPlans<WeekPlan>(username);
  const next = nextPlans(history, ranked);
  if (next !== history) await saveDrillPlans(username, next);
  const plan = next.find((p) => p.week === weekOf());
  return plan && plan.decks.length ? plan : null;
}

function weekView(plan: WeekPlan, inputs: DeckInput[], log: LogEntry[]): WeekView {
  const start = weekDayStart(plan.week);
  const ids = new Map(plan.decks.map((d) => [d, new Set(inputs.find((x) => x.id === d)?.cards.map((c) => c.item.id) ?? [])]));
  const firsts = new Map<string, LogEntry>();
  for (const e of log) if (e.t >= start && !firsts.has(e.id)) firsts.set(e.id, e); // first try of the week per position
  const week = [...firsts.values()];
  return {
    week: plan.week,
    today: dayDeck(plan),
    perDay: PER_DAY,
    decks: plan.decks.map((d) => {
      const mine = week.filter((e) => ids.get(d)!.has(e.id));
      return { id: d, done: mine.length, solved: mine.filter((e) => e.solved).length, target: WEEK_TARGET };
    }),
    days: Array.from({ length: 7 }, (_, i) => {
      const t0 = weekDayStart(plan.week, i), t1 = weekDayStart(plan.week, i + 1); // local days (DST-safe)
      const inPlan = (e: LogEntry) => plan.decks.some((d) => ids.get(d)!.has(e.id));
      return { date: localDay(t0), deck: dayDeck(plan, t0 + 43_200_000), n: week.filter((e) => e.t >= t0 && e.t < t1 && inPlan(e)).length };
    }),
  };
}

export async function drillsOverview(username: string): Promise<DrillsOverview> {
  const [inputs, ids, byGame, profile, log] = await Promise.all([
    deckInputs(username), listAnalyzedIds(username), loadGameMap(username), getProfile(username), loadTrainingLog<LogEntry>(username),
  ]);
  const openingStat = new Map(profile.openings.map((o) => [`op:${o.color}:${o.name}`, o]));
  const monthAgo = Date.now() - 30 * 86_400_000;
  const tries = new Map<string, boolean>();
  for (const e of log) if (e.t >= monthAgo) tries.set(e.id, e.solved); // latest first try per position
  const practiceOf = new Map(inputs.map((d) => {
    const mine = d.cards.map((c) => tries.get(c.item.id)).filter((x) => x !== undefined);
    return [d.id, { n: mine.length, solved: mine.filter(Boolean).length }];
  }));
  const since = Date.now() / 1000 - 90 * 86_400;
  const times = ids.map((id) => byGame.get(id)?.endTime ?? 0);
  const recentGames = times.filter((t) => t >= since).length;
  const yearGames = times.filter((t) => t < since && t >= since - 365 * 86_400).length;
  // Happening less or more: positions per reviewed game, last 90 days vs the year before.
  const decks = rankDecks(inputs, { recentGames }).map((d) => {
    const o = openingStat.get(d.id);
    const extra = { practice: practiceOf.get(d.id)!, opening: o ? { games: o.games, score: Math.round(scorePct({ w: o.wins, d: o.draws, l: o.losses })) } : null };
    if (recentGames < 10 || yearGames < 20 || d.id.startsWith("clk:fast") || d.id === "pos:plan") return { ...d, ...extra, trend: null };
    const recentRate = d.stats.recent / recentGames, earlierRate = d.stats.earlier / yearGames;
    return { ...d, ...extra, trend: { status: trendOf(earlierRate, recentRate), recentRate: Math.round(recentRate * 100) / 100, earlierRate: Math.round(earlierRate * 100) / 100 } };
  });
  const categories = (Object.keys(CATEGORIES) as DrillCategory[]).map((key) => {
    const mine = decks.filter((d) => d.category === key);
    return { key, ...CATEGORIES[key], score: Math.round(mine.reduce((a, d) => a + d.score, 0) * 100) / 100, decks: mine.length };
  }).sort((a, b) => b.score - a.score);
  const plan = await weekPlan(username, decks);
  return {
    week: plan ? weekView(plan, inputs, log) : null,
    decks,
    categories,
    totals: {
      positions: new Set(inputs.filter((d) => decks.some((x) => x.id === d.id)).flatMap((d) => d.cards.map((c) => c.item.id))).size,
      due: decks.reduce((a, d) => a + d.stats.due, 0),
      mastered: decks.reduce((a, d) => a + d.stats.mastered, 0),
    },
    top: topDecks(decks, 3).map((d) => d.id),
    reviewedGames: ids.length,
    recentGames,
  };
}

async function recentGameCount(username: string): Promise<number> {
  const [ids, byGame] = await Promise.all([listAnalyzedIds(username), loadGameMap(username)]);
  const since = Date.now() / 1000 - 90 * 86_400;
  return ids.filter((id) => (byGame.get(id)?.endTime ?? 0) >= since).length;
}

export interface DrillSession {
  title: string;
  items: (TrainItem & { deck: string; hint: string })[];
  decks: { id: string; title: string; icon: string }[];
  level: { model: number; lichess: number; site: "chesscom" | "lichess" } | null;
}

/**
 * A drill session: one deck ("tac:fork"), one category ("cat:tactics": its top decks mixed), or "top":
 * the player's three highest-ROI decks across all categories, mixed.
 */
export async function drillSession(username: string, which: string, size = 10): Promise<DrillSession | null> {
  const [inputs, recentGames] = await Promise.all([deckInputs(username), recentGameCount(username)]);
  const ranked = rankDecks(inputs, { recentGames });
  const byId = new Map(inputs.map((d) => [d.id, d]));
  let pick: Deck[];
  let title: string;
  if (which === "top") {
    pick = topDecks(ranked, 3);
    title = "Your top 3 weaknesses";
  } else if (which === "week" || which === "today") {
    const plan = await weekPlan(username, ranked);
    if (!plan) return null;
    const today = which === "today" ? dayDeck(plan) : "mix";
    pick = today === "mix" ? ranked.filter((d) => plan.decks.includes(d.id)) : ranked.filter((d) => d.id === today);
    if (!pick.length) return null;
    title = today === "mix" ? "This week's plan: all three" : `Today's drill: ${pick[0].title}`;
  } else if (which.startsWith("cat:")) {
    const cat = which.slice(4) as DrillCategory;
    if (!CATEGORIES[cat]) return null;
    pick = ranked.filter((d) => d.category === cat && d.stats.due).slice(0, 3);
    title = CATEGORIES[cat].title;
  } else {
    const id = which === "con:clock" ? "clk:pressure" : which; // the clock lesson's positions live in the clock category
    const one = ranked.find((d) => d.id === id);
    if (!one) return null;
    pick = [one];
    title = one.title;
  }
  // Each deck's drill order; Maia ranks new positions learnable-first within the first few of each.
  const profile = await getProfile(username);
  const ordered = pick.map((d) => ({ deck: d, items: deckOrder(byId.get(d.id)!.cards).slice(0, size * 2) }));
  const model = await attachLearnability(username, profile.lichessLevel, { blindspot: ordered.flatMap((o) => o.items), opening: [], clock: [], quiet: [] });
  if (model) {
    for (const o of ordered) {
      const cards = byId.get(o.deck.id)!.cards.filter((c) => o.items.includes(c.item));
      o.items = deckOrder(cards).slice(0, size);
    }
  }
  const mixed = mixDecks(ordered.map((o) => ({ id: o.deck.id, score: o.deck.score, items: o.items })), size);
  const hint = new Map(pick.map((d) => [d.id, d.hint]));
  return {
    title,
    items: mixed.map(({ deck, item }) => ({ ...item, deck, hint: hint.get(deck) ?? "" })),
    decks: pick.map((d) => ({ id: d.id, title: d.title, icon: d.icon })),
    level: model ? { model, lichess: profile.lichessLevel, site: siteOf(username) } : null,
  };
}

// "Your highest-ROI fixes": a short, ranked list of what to work on, built only from the
// player's own data (games, engine-scanned openings, reviewed mistakes, clock use).
// Ranking uses expected points (a win is 1, a draw 0.5): a habit that gives up 15% win chance
// in 20 games costs about 3 points. Every number shown to the player is a count from their games.
import type { ClockReport } from "./clock";
import type { OpeningReport } from "./openings";
import { scorePct } from "./openings";
import type { PlayerProfile } from "./types";

export interface PlanItem {
  kind: "leak" | "opening" | "time" | "pattern" | "scan" | "clock" | "chances" | "lesson";
  title: string;
  detail: string;
  points: number; // estimated points at stake (for ranking only)
  href: string;
  cta: string;
  drill?: string; // a drill deck on /drills that trains it (drills.ts deck id)
}

const TAG_TEXT: Record<string, string> = {
  "hung-piece": "leaving pieces hanging", "missed-tactic": "missing tactics", "allowed-tactic": "allowing tactics",
  "missed-mate": "missing mates", "allowed-mate": "allowing mates", "king-safety": "king safety", "pawn-structure": "pawn structure",
  "center-control": "giving up the center", "passive-pieces": "passive pieces", "development": "slow development",
};

/** "7.Nf3" or "6...d6" for the move at a 0-based ply index. */
function numbered(index: number, san: string): string {
  return `${Math.floor(index / 2) + 1}${index % 2 === 0 ? "." : "..."}${san}`;
}

/** The top lesson (lessonData.ts), summarized for the plan. */
export interface PlanLesson { concept: string; title: string; principle: string; count: number; games: number; points: number; share: number }

export function buildPlan(username: string, profile: PlayerProfile, reports: OpeningReport[], clock: ClockReport | null = null, lesson: PlanLesson | null = null): PlanItem[] {
  const items: PlanItem[] = [];
  const u = encodeURIComponent(username);
  const overall = scorePct({ w: profile.results.win, d: profile.results.draw, l: profile.results.loss });

  // 1. Opening habits that leak points, from engine-scanned openings.
  for (const r of reports) {
    // Skip habits the player has already broken lately (faced it recently and never repeated it).
    const live = r.leaks.filter((x) => !x.practical && !(x.trend && x.trend.faced >= 2 && x.trend.repeated === 0));
    for (const l of live.slice(0, 2)) {
      items.push({
        kind: "leak",
        title: `${r.family}: ${numbered(l.path.length, l.san)} after ${l.path.length ? numbered(l.path.length - 1, l.path[l.path.length - 1].san) : "the start"}`,
        detail: `You play ${l.san} here (${l.count} games); a habit worth breaking: it gives up ${l.winLoss}% win chance each time. Stockfish plays ${l.bestSan}.${l.trend?.faced ? ` Last ${l.trend.days} days: ${l.trend.repeated} of ${l.trend.faced} times.` : ""}`,
        points: (l.count * l.winLoss) / 100,
        href: `/openings/${u}?color=${r.color}&opening=${encodeURIComponent(r.family)}`,
        cta: "Drill it",
        drill: `op:${r.color}:${r.family}`,
      });
    }
  }

  // 2. The frequent opening that scores worst compared with the player's average.
  const frequent = profile.openings.filter((o) => o.games >= Math.max(20, profile.games * 0.01));
  const worst = frequent
    .map((o) => ({ o, s: scorePct({ w: o.wins, d: o.draws, l: o.losses }) }))
    .filter((x) => x.s < overall - 4)
    .sort((a, b) => (overall - b.s) * b.o.games - (overall - a.s) * a.o.games)[0];
  if (worst) {
    const scanned = reports.some((r) => r.color === worst.o.color && r.family === worst.o.name);
    items.push({
      kind: "opening",
      title: `${worst.o.name} as ${worst.o.color === "w" ? "White" : "Black"} is your weakest frequent opening`,
      detail: `${Math.round(worst.s)}% in ${worst.o.games} games, against ${Math.round(overall)}% overall. ${scanned ? "Its leaks are in the opening lab." : "Scan it to see where those games go wrong."}`,
      points: ((overall - worst.s) / 100) * worst.o.games * 0.5, // assume half of the gap is fixable
      href: `/openings/${u}?color=${worst.o.color}&opening=${encodeURIComponent(worst.o.name)}`,
      cta: scanned ? "Study it" : "Scan it",
      drill: `op:${worst.o.color}:${worst.o.name}`,
    });
  }

  // 3. Clock: games lost on time.
  const losses = profile.results.loss;
  const per = profile.time.avgSecondsPerMove;
  const pace = ["opening", "middlegame", "endgame"].filter((k) => per[k] !== undefined).map((k) => `${per[k]}s per move in the ${k}`).join(", ");
  if (profile.time.lossesOnTime >= 5 && losses && profile.time.lossesOnTime / losses >= 0.08) {
    items.push({
      kind: "time",
      title: "Stop losing on time",
      detail: `${profile.time.lossesOnTime} of your ${losses} losses (${Math.round((profile.time.lossesOnTime / losses) * 100)}%) were on time, and you drop below 10% of your clock in ${Math.round(profile.time.timeTroubleRate * 100)}% of games.${pace ? ` You average ${pace}.` : ""}`,
      points: profile.time.lossesOnTime * 0.3,
      href: `/clock/${u}`,
      cta: "Open the clock lab",
    });
  }

  // 3b. Long thinks that miss the strong move (from the clock lab's engine check). Points count only
  // the scanned games, no extrapolation, and assume half of it is fixable.
  if (clock) {
    const o = clock.stats.opportunity;
    const missedLong = clock.missedAttacks.filter((m) => m.long);
    if (o.long.n >= 10 && missedLong.length >= 5) {
      const lg = Math.round((o.long.good / o.long.n) * 100), nm = o.normal.n ? Math.round((o.normal.good / o.normal.n) * 100) : null;
      items.push({
        kind: "clock",
        title: "Long thinks that don't find the move",
        detail: `When one move was clearly best, your long thinks found it ${lg}% of the time${nm !== null ? ` (normal-speed moves: ${nm}%)` : ""}, across ${clock.gamesScanned} recent games. Train spotting it fast in your own positions.`,
        points: missedLong.reduce((a, m) => a + m.winLoss, 0) / 100 / 2,
        href: `/clock/${u}`,
        cta: "Spot it fast",
        drill: "clk:fast",
      });
    }
  }

  // 3c. Quiet positions that eat the clock: long thinks where a plan would have done.
  if (clock && clock.quiet.long >= 20 && clock.quietMisses.length >= 5) {
    const q = clock.stats.quiet.long;
    items.push({
      kind: "clock",
      title: "Quiet positions eat your clock",
      detail: `${Math.round(q.secs / 60)} minutes of long thinks in quiet positions over ${clock.gamesScanned} games, ${q.mistakes} ending in a mistake. In ${Math.round((clock.quiet.manyGood / clock.quiet.long) * 100)}% of them several moves were about equally good. Practise picking a plan fast.`,
      points: clock.quietMisses.reduce((a, m) => a + m.winLoss, 0) / 100 / 2,
      href: `/clock/${u}`,
      cta: "Pick a plan",
      drill: "pos:plan",
    });
  }

  // 4. Where reviewed mistakes concentrate: the top lesson, or (with too few to build one) the top tag.
  const tags = Object.entries(profile.mistakeTags).filter(([t]) => TAG_TEXT[t]).sort((a, b) => b[1] - a[1]);
  if (lesson) {
    items.push({
      kind: "lesson",
      title: `Lesson: ${lesson.title}`,
      detail: `${lesson.count} of your mistakes in ${lesson.games} reviewed games come down to one idea (${lesson.share}% of the win chance you lost): ${lesson.principle}`,
      points: lesson.points,
      href: `/lessons/${u}`,
      cta: "Start the lesson",
      drill: `con:${lesson.concept}`,
    });
  } else if (profile.reviewedGames >= 3 && tags[0]) {
    const [t, c] = tags[0];
    items.push({
      kind: "pattern",
      title: `Your recurring mistake: ${TAG_TEXT[t]}`,
      detail: `${c} of the mistakes in your ${profile.reviewedGames} reviewed games. They are waiting as puzzles in your blindspot trainer.`,
      points: (c / profile.reviewedGames) * 2,
      href: `/player/${u}#trainer`,
      cta: "Train it",
    });
  }

  // 5. Opponent mistakes the player let go (from reviewed games).
  const ch = profile.chances;
  const chancesIsLesson = lesson?.concept === "what-changed"; // the lesson covers it, with examples and a test
  if (ch && ch.faced >= 5 && ch.missed >= 3 && ch.missed / ch.faced >= 0.25) {
    if (chancesIsLesson) {
      const it = items.find((x) => x.kind === "lesson");
      if (it) {
        it.detail += ` Across all reviewed games you punished ${ch.punished} of ${ch.faced} opponent mistakes.`;
        it.points = Math.max(it.points, ch.givenBack / 100);
      }
    } else items.push({
      kind: "chances",
      title: "Punish your opponents' mistakes",
      detail: `Your opponents made ${ch.faced} mistakes in your ${profile.reviewedGames} reviewed games and you punished ${ch.punished} (${Math.round((ch.punished / ch.faced) * 100)}%)` +
        `${ch.bigFaced ? `, ${ch.bigPunished} of their ${ch.bigFaced} blunders` : ""}. The ones you let go gave back ${ch.givenBack}% win chance in total.`,
      points: ch.givenBack / 100,
      href: `/player/${u}?pattern=missed-punish#trainer`,
      cta: "Train it",
      drill: "con:what-changed",
    });
  }

  // 6. Big openings nobody has scanned yet.
  const unscanned = profile.openings.filter((o) => o.games >= 30 && !reports.some((r) => r.color === o.color && r.family === o.name)).slice(0, 2);
  for (const o of unscanned) {
    items.push({
      kind: "scan",
      title: `Scan your ${o.name} as ${o.color === "w" ? "White" : "Black"}`,
      detail: `${o.games} games, ${Math.round(scorePct({ w: o.wins, d: o.draws, l: o.losses }))}% score. Stockfish will find the habits that cost you in it.`,
      points: o.games * 0.01,
      href: `/openings/${u}?color=${o.color}&opening=${encodeURIComponent(o.name)}`,
      cta: "Scan it",
    });
  }

  return items.sort((a, b) => b.points - a.points).slice(0, 6);
}

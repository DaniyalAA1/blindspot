// Rating scales. Maia's models are named by Lichess rating (they were trained on Lichess games), but
// chess.com ratings run lower, a lot lower at club level. This converts a chess.com blitz rating to
// the Lichess blitz scale so a chess.com player gets the Maia model of their real peers. Pure.
//
// Source: ChessGoals rating comparison (chessgoals.com/rating-comparison, updated July 2026; 1,935
// players with both blitz ratings, RD < 150; about half of players fall within +/-70 of the row).
// It is keyed on chess.com blitz only; there is no published table for chess.com rapid or bullet.
import { siteOf } from "./players";

// [chess.com blitz, Lichess blitz]
const CHESSCOM_BLITZ_TO_LICHESS: [number, number][] = [
  [500, 1090], [600, 1160], [700, 1225], [800, 1290], [900, 1360], [1000, 1425], [1100, 1490],
  [1200, 1555], [1300, 1620], [1400, 1685], [1500, 1755], [1600, 1820], [1700, 1885], [1800, 1950],
  [1900, 2015], [2000, 2080], [2100, 2145], [2200, 2210], [2300, 2275], [2400, 2340],
];

/** A chess.com blitz rating on the Lichess blitz scale (linear between table rows, end slopes beyond). */
export function chesscomToLichess(rating: number): number {
  const t = CHESSCOM_BLITZ_TO_LICHESS;
  let i = t.findIndex(([c]) => c >= rating);
  if (i <= 0) i = i === 0 ? 1 : t.length - 1; // below the first row: first segment; above the last: last
  const [c0, l0] = t[i - 1];
  const [c1, l1] = t[i];
  return Math.round(l0 + ((rating - c0) * (l1 - l0)) / (c1 - c0));
}

export interface RatedGame { endTime: number; timeClass: string; rating: number }

/**
 * The player's level on the Lichess scale, for Maia: the median of their 100 most recent rated games,
 * blitz preferred (it is what the conversion is measured on), then rapid and bullet, then anything.
 * chess.com ratings are converted; Lichess ratings are used as they are. 0 if unknown.
 */
export function lichessLevel(username: string, games: RatedGame[]): number {
  const rated = games.filter((g) => g.rating > 0).sort((a, b) => b.endTime - a.endTime);
  const pick = (cls: string[]) => rated.filter((g) => cls.includes(g.timeClass)).slice(0, 100).map((g) => g.rating);
  const ratings = [pick(["blitz"]), pick(["rapid"]), pick(["bullet"]), rated.slice(0, 100).map((g) => g.rating)].find((r) => r.length >= 10)
    ?? rated.slice(0, 100).map((g) => g.rating);
  if (!ratings.length) return 0;
  const sorted = [...ratings].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return siteOf(username) === "lichess" ? median : chesscomToLichess(median);
}

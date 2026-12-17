// "Chances you missed": the opponent made a mistake, and did the player punish it?
// Stockfish decides how big the gift was (the opponent's win% lost) and whether the reply kept it
// (the player's win% lost on the next move). This file only does the bookkeeping, so it stays pure.
import type { Color, PlyAnalysis } from "./types";

/** An opponent move must give up at least this much win chance to count as a chance (a "mistake" or worse). */
export const MIN_GIFT = 10;

export type ChancePly = Pick<PlyAnalysis, "ply" | "color" | "san" | "winLoss" | "winBefore" | "bestSan" | "isBest">;

export interface Chance {
  oppPly: number; // the opponent's mistake
  oppSan: string;
  gift: number; // win% the opponent gave away
  replyPly: number; // the player's answer
  replySan: string;
  bestSan: string; // Stockfish's punishing move
  givenBack: number; // win% the reply gave back
  kept: number; // gift - givenBack, floored at 0
  punished: boolean;
}

/** The reply gave back too much: at least 5 points, and at least 40% of the gift. */
export function isMissed(gift: number, givenBack: number): boolean {
  return givenBack >= 5 && givenBack >= gift * 0.4;
}

export function findChances(plies: ChancePly[], userColor: Color | null): Chance[] {
  if (!userColor) return [];
  const out: Chance[] = [];
  for (let i = 0; i + 1 < plies.length; i++) {
    const opp = plies[i];
    const reply = plies[i + 1];
    if (opp.color === userColor || reply.color !== userColor || opp.winLoss < MIN_GIFT) continue;
    const givenBack = reply.isBest ? 0 : reply.winLoss;
    out.push({
      oppPly: opp.ply,
      oppSan: opp.san,
      gift: Math.round(opp.winLoss),
      replyPly: reply.ply,
      replySan: reply.san,
      bestSan: reply.bestSan,
      givenBack: Math.round(givenBack),
      kept: Math.max(0, Math.round(opp.winLoss - givenBack)),
      punished: !isMissed(opp.winLoss, givenBack),
    });
  }
  return out;
}

export interface ChanceStats {
  faced: number; // opponent mistakes the player could answer
  punished: number;
  missed: number;
  givenBack: number; // total win% given back on missed chances
  bigFaced: number; // opponent blunders (gift >= 15)
  bigPunished: number;
}

export function emptyChanceStats(): ChanceStats {
  return { faced: 0, punished: 0, missed: 0, givenBack: 0, bigFaced: 0, bigPunished: 0 };
}

export function addChanceStats(into: ChanceStats, chances: Chance[]): ChanceStats {
  for (const c of chances) {
    into.faced++;
    if (c.punished) into.punished++;
    else {
      into.missed++;
      into.givenBack += c.givenBack;
    }
    if (c.gift >= 15) {
      into.bigFaced++;
      if (c.punished) into.bigPunished++;
    }
  }
  return into;
}

/** The tag added to a key moment that was a missed chance (feeds the trainer and the profile). */
export const MISSED_PUNISH_TAG = "missed-punish";

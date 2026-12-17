// "Ask the coach", pure part: which moves a question names. Code decides this (and whether each is
// legal) before any engine or AI work, so the coach can only talk about moves that were checked.
import { Chess } from "chess.js";

// Same pattern as explain.ts: piece moves, pawn captures and castling (bare squares like "e4" are left alone).
const PIECE_MOVE = /\b(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|O-O(?:-O)?)[+#]?/g;

export interface AskedMove { text: string; san: string; uci: string }

const TOKEN = /(?<![\w-])([KQRBNkqrbn]?[a-h]?[1-8]?x?[a-h][1-8](?:=?[QRBNqrbn])?[+#!?]*|[O0]-[O0](?:-[O0])?)(?![\w-])/g;
const SQUARE_CONTEXT = /\b(on|at|from|to|the|of|towards?)\s+$/i; // "the pawn on e4": a square, not a move

function tryMove(fen: string, san: string): { san: string; uci: string } | null {
  try {
    const m = new Chess(fen).move(san);
    return { san: m.san, uci: m.from + m.to + (m.promotion ?? "") };
  } catch {
    return null;
  }
}

/** The moves a question names, read in the position it asks about. At most `max` legal moves. */
export function movesInQuestion(fen: string, question: string, max = 3): { legal: AskedMove[]; illegal: string[] } {
  const legal: AskedMove[] = [];
  const illegal: string[] = [];
  for (const match of question.matchAll(TOKEN)) {
    const raw = match[1].replace(/[!?]+$/, "");
    const t = raw.replace(/0/g, "O");
    const bareSquare = /^[a-h][1-8]$/.test(t);
    if (bareSquare && SQUARE_CONTEXT.test(question.slice(0, match.index))) continue;
    // Readings to try, most likely first. Lowercase piece letters are common when typing; "b" could
    // be a pawn on the b-file (bxc4) or a bishop (bc4).
    const readings = /^[kqrn]/.test(t) ? [t[0].toUpperCase() + t.slice(1)]
      : /^b/.test(t) && !bareSquare ? (/^bx/.test(t) ? [t, "B" + t.slice(1)] : ["B" + t.slice(1), t])
      : [t];
    const found = readings.map((r) => tryMove(fen, r)).find(Boolean);
    if (found) {
      if (!legal.some((m) => m.uci === found.uci) && legal.length < max) legal.push({ text: raw, ...found });
    } else if (!bareSquare && !illegal.includes(raw)) {
      illegal.push(raw); // a bare square that isn't a legal pawn move is just a square
    }
  }
  return { legal, illegal };
}

/** The moves a coach's sentence names that are not among the checked facts (so the sentence is dropped). */
export function unverified(sentence: string, known: Set<string>): string[] {
  return (sentence.match(PIECE_MOVE) ?? []).map((m) => m.replace(/[+#]/g, "")).filter((m) => !known.has(m));
}

/** Cache key for a first question: the same position, review and question (case, spacing and end punctuation ignored). */
export function askKey(gameId: string, ply: number, reviewedAt: number, question: string): string {
  const q = question.toLowerCase().replace(/\s+/g, " ").trim().replace(/[\s?.!]+$/, "");
  return `${gameId}:${ply}:${reviewedAt}|${q}`;
}

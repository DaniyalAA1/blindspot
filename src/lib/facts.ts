// Position facts: everything here is computed from the board, never guessed.
// These facts are what the coach (Claude) is allowed to talk about.
import { Chess, type Square } from "chess.js";
import type {
  Color,
  EngineLine,
  LineOutcome,
  MoveFacts,
  PawnStructure,
  PieceRef,
  Ply,
  PlyAnalysis,
  PositionFacts,
  SideFacts,
} from "./types";

export const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const NAME: Record<string, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
const FILES = "abcdefgh";
const other = (c: Color): Color => (c === "w" ? "b" : "w");
const sideName = (c: Color) => (c === "w" ? "White" : "Black");

const fileOf = (sq: string) => FILES.indexOf(sq[0]);
const rankOf = (sq: string) => Number(sq[1]);
const sq = (f: number, r: number) => `${FILES[f]}${r}` as Square;
export const isDarkSquare = (s: string) => (fileOf(s) + rankOf(s)) % 2 === 1; // a1 (0+1) is dark, h1 (7+1) is light

function allSquares(): Square[] {
  const out: Square[] = [];
  for (let r = 1; r <= 8; r++) for (let f = 0; f < 8; f++) out.push(sq(f, r));
  return out;
}
const SQUARES = allSquares();

function piecesOf(chess: Chess, color: Color): PieceRef[] {
  const out: PieceRef[] = [];
  for (const s of SQUARES) {
    const p = chess.get(s);
    if (p && p.color === color) out.push({ square: s, piece: p.type, color });
  }
  return out;
}

/**
 * A piece is "hanging" if the opponent attacks it and either nothing defends it,
 * or the cheapest attacker is worth less than the piece. Pins are ignored, so this
 * is a heuristic, which is why we only surface it when the engine line agrees.
 */
export function hangingPieces(chess: Chess, color: Color): PieceRef[] {
  const out: PieceRef[] = [];
  for (const p of piecesOf(chess, color)) {
    if (p.piece === "k") continue;
    const attackers = chess.attackers(p.square as Square, other(color));
    if (attackers.length === 0) continue;
    const defenders = chess.attackers(p.square as Square, color);
    const cheapest = Math.min(...attackers.map((a) => VALUE[chess.get(a)!.type] || 100));
    if (defenders.length === 0 || cheapest < VALUE[p.piece]) out.push(p);
  }
  return out;
}

export function pawnStructure(chess: Chess, color: Color): PawnStructure {
  const mine: string[] = [];
  const theirs: string[] = [];
  for (const s of SQUARES) {
    const p = chess.get(s);
    if (p?.type === "p") (p.color === color ? mine : theirs).push(s);
  }
  const fwd = color === "w" ? 1 : -1;
  const filesWith = (list: string[]) => new Set(list.map(fileOf));
  const myFiles = filesWith(mine);

  const isolated = mine.filter((s) => !myFiles.has(fileOf(s) - 1) && !myFiles.has(fileOf(s) + 1));
  const doubled: string[] = [];
  for (let f = 0; f < 8; f++) {
    const onFile = mine.filter((s) => fileOf(s) === f).sort((a, b) => (rankOf(a) - rankOf(b)) * fwd);
    if (onFile.length > 1) doubled.push(...onFile.slice(0, -1)); // the rear ones
  }
  const passed = mine.filter((s) =>
    !theirs.some((t) => Math.abs(fileOf(t) - fileOf(s)) <= 1 && (rankOf(t) - rankOf(s)) * fwd > 0),
  );
  const backward = mine.filter((s) => {
    if (isolated.includes(s)) return false;
    const supportBehind = mine.some(
      (o) => o !== s && Math.abs(fileOf(o) - fileOf(s)) === 1 && (rankOf(s) - rankOf(o)) * fwd >= 0,
    );
    if (supportBehind) return false;
    const stopRank = rankOf(s) + fwd;
    if (stopRank < 1 || stopRank > 8) return false;
    const stop = sq(fileOf(s), stopRank);
    return chess.attackers(stop, other(color)).some((a) => chess.get(a)?.type === "p");
  });
  let islands = 0;
  for (let f = 0; f < 8; f++) if (myFiles.has(f) && !myFiles.has(f - 1)) islands++;
  return { isolated, doubled, passed, backward, islands };
}

/** Squares in a side's own camp that none of its pawns can ever attack again. */
function weakSquares(chess: Chess, color: Color): string[] {
  const ranks = color === "w" ? [3, 4] : [6, 5];
  const fwd = color === "w" ? 1 : -1;
  const myPawns = SQUARES.filter((s) => {
    const p = chess.get(s);
    return p?.type === "p" && p.color === color;
  });
  const out: string[] = [];
  for (const r of ranks) {
    for (let f = 1; f <= 6; f++) {
      // A pawn on an adjacent file that is still behind this square could advance to guard it.
      const guardable = myPawns.some((p) => Math.abs(fileOf(p) - f) === 1 && (r - rankOf(p)) * fwd > 0);
      if (guardable) continue;
      const s = sq(f, r);
      const occ = chess.get(s);
      if (occ?.type === "p" && occ.color === color) continue;
      // Only count it if the opponent can realistically use it (attacks it now).
      if (chess.attackers(s, other(color)).length > 0) out.push(s);
    }
  }
  return out;
}

function withTurn(fen: string, color: Color): Chess | null {
  const parts = fen.split(" ");
  parts[1] = color;
  parts[3] = "-";
  try {
    return new Chess(parts.join(" "));
  } catch {
    return null;
  }
}

function sideFacts(chess: Chess, color: Color): SideFacts {
  const pieces = piecesOf(chess, color);
  const counts: Record<string, number> = { p: 0, n: 0, b: 0, r: 0, q: 0 };
  let material = 0;
  const bishops = { light: 0, dark: 0 };
  for (const p of pieces) {
    if (p.piece === "k") continue;
    counts[p.piece]++;
    material += VALUE[p.piece];
    if (p.piece === "b") bishops[isDarkSquare(p.square) ? "dark" : "light"]++;
  }
  const pawnSquares = pieces.filter((p) => p.piece === "p").map((p) => p.square);
  const king = pieces.find((p) => p.piece === "k")?.square ?? (color === "w" ? "e1" : "e8");
  const home = color === "w" ? 1 : 8;
  const fwd = color === "w" ? 1 : -1;
  const castled = rankOf(king) === home && [0, 1, 2, 6, 7].includes(fileOf(king));

  let kingShield = 0;
  const openFilesNearKing: string[] = [];
  for (let f = fileOf(king) - 1; f <= fileOf(king) + 1; f++) {
    if (f < 0 || f > 7) continue;
    const shielded = [1, 2].some((d) => {
      const r = rankOf(king) + d * fwd;
      if (r < 1 || r > 8) return false;
      const p = chess.get(sq(f, r));
      return p?.type === "p" && p.color === color;
    });
    if (shielded) kingShield++;
    if (!pawnSquares.some((s) => fileOf(s) === f)) openFilesNearKing.push(FILES[f]);
  }

  let centerControl = 0;
  for (const c of ["d4", "e4", "d5", "e5"] as Square[]) {
    centerControl += chess.attackers(c, color).length;
    const occ = chess.get(c);
    if (occ?.type === "p" && occ.color === color) centerControl += 1;
  }

  const minorHomes = color === "w" ? ["b1", "g1", "c1", "f1"] : ["b8", "g8", "c8", "f8"];
  const undevelopedMinors = minorHomes.filter((s) => {
    const p = chess.get(s as Square);
    return p && p.color === color && (p.type === "n" || p.type === "b");
  });

  const asMover = withTurn(chess.fen(), color);
  const mobility = asMover ? asMover.moves().length : 0;

  return {
    material,
    pieces: counts,
    hanging: hangingPieces(chess, color),
    pawns: pawnStructure(chess, color),
    kingSquare: king,
    castled,
    kingShield,
    openFilesNearKing,
    centerControl,
    undevelopedMinors,
    mobility,
    bishops,
    pawnsOnLight: pawnSquares.filter((s) => !isDarkSquare(s)).length,
    pawnsOnDark: pawnSquares.filter(isDarkSquare).length,
    weakSquares: weakSquares(chess, color),
  };
}

export function positionFacts(fen: string): PositionFacts {
  const chess = new Chess(fen);
  const w = sideFacts(chess, "w");
  const b = sideFacts(chess, "b");
  const nonPawn = w.material - w.pieces.p + (b.material - b.pieces.p);
  const fullmove = Number(fen.split(" ")[5] ?? 1);
  const phase: PositionFacts["phase"] =
    nonPawn <= 26 || (w.pieces.q === 0 && b.pieces.q === 0 && nonPawn <= 32)
      ? "endgame"
      : fullmove <= 12 && w.undevelopedMinors.length + b.undevelopedMinors.length >= 2
        ? "opening"
        : "middlegame";
  const openFiles: string[] = [];
  const halfOpenFiles = { w: [] as string[], b: [] as string[] };
  for (let f = 0; f < 8; f++) {
    let wp = false,
      bp = false;
    for (let r = 1; r <= 8; r++) {
      const p = chess.get(sq(f, r));
      if (p?.type === "p") {
        if (p.color === "w") wp = true;
        else bp = true;
      }
    }
    if (!wp && !bp) openFiles.push(FILES[f]);
    else if (!wp) halfOpenFiles.w.push(FILES[f]);
    else if (!bp) halfOpenFiles.b.push(FILES[f]);
  }
  return { fen, turn: chess.turn() as Color, inCheck: chess.inCheck(), phase, w, b, openFiles, halfOpenFiles };
}

/** The king's square and its neighbours. */
function kingZone(chess: Chess, color: Color): Square[] {
  const k = SQUARES.find((s) => { const p = chess.get(s); return p?.type === "k" && p.color === color; });
  if (!k) return [];
  const out: Square[] = [];
  for (let df = -1; df <= 1; df++)
    for (let dr = -1; dr <= 1; dr++) {
      const f = fileOf(k) + df, r = rankOf(k) + dr;
      if (f >= 0 && f < 8 && r >= 1 && r <= 8) out.push(sq(f, r));
    }
  return out;
}

/**
 * Pressure on a king: how many attacks the attacker's pieces (not pawns or king) make on the defender's king zone,
 * and how many distinct pieces take part.
 */
export function kingPressure(fen: string, attacker: Color): { attacks: number; pieces: number } {
  const chess = new Chess(fen);
  const seen = new Set<string>();
  let attacks = 0;
  for (const z of kingZone(chess, other(attacker))) {
    for (const a of chess.attackers(z, attacker)) {
      const t = chess.get(a)?.type;
      if (t === "p" || t === "k") continue;
      attacks++;
      seen.add(a);
    }
  }
  return { attacks, pieces: seen.size };
}

export type PositionKind = "attack" | "defense" | "quiet";

/**
 * What kind of position the side to move faces: attacking (their pieces bear down on the enemy king),
 * defending (the reverse), or quiet. Judged from the board only, before the engine says anything.
 */
export function positionKind(fen: string): PositionKind {
  const mover = fen.split(" ")[1] === "b" ? "b" : "w";
  const mine = kingPressure(fen, mover);
  const theirs = kingPressure(fen, other(mover));
  const hot = (p: { attacks: number; pieces: number }) => p.pieces >= 3 || (p.attacks >= 4 && p.pieces >= 2);
  if (hot(mine) && mine.attacks >= theirs.attacks) return "attack";
  if (hot(theirs)) return "defense";
  return "quiet";
}

/** Every check and capture available to the side to move (SAN): the first moves to look at in a sharp position. */
export function checksAndCaptures(fen: string): { checks: string[]; captures: string[] } {
  const chess = new Chess(fen);
  const checks: string[] = [];
  const captures: string[] = [];
  for (const m of chess.moves({ verbose: true })) {
    if (m.san.includes("+") || m.san.includes("#")) checks.push(m.san);
    if (m.captured) captures.push(m.san);
  }
  return { checks, captures };
}

/**
 * Pawn breaks: pushes (one square, or two from the starting rank) that would put a pawn where
 * it attacks an enemy pawn. These are the levers most opening plans revolve around (f4 in the
 * Vienna, c5 in the French, ...). Pins and safety are ignored: this says what is possible
 * structurally, the engine says whether it is good. Returned as "f4-f5" style strings.
 */
export function pawnBreaks(fen: string, color: Color): string[] {
  const chess = new Chess(fen);
  const dir = color === "w" ? 1 : -1;
  const startRank = color === "w" ? 2 : 7;
  const out: string[] = [];
  for (const from of SQUARES) {
    const p = chess.get(from);
    if (p?.type !== "p" || p.color !== color) continue;
    const f = fileOf(from), r = rankOf(from);
    const steps = r === startRank ? [1, 2] : [1];
    for (const n of steps) {
      const tr = r + dir * n;
      if (tr < 1 || tr > 8) break;
      if (chess.get(sq(f, r + dir * n))) break; // blocked (also blocks the double step)
      if (n === 2 && chess.get(sq(f, r + dir))) break;
      const hits = [f - 1, f + 1].some((af) => {
        const ar = tr + dir;
        if (af < 0 || af > 7 || ar < 1 || ar > 8) return false;
        const t = chess.get(sq(af, ar));
        return t?.type === "p" && t.color === other(color);
      });
      if (hits) out.push(`${from}-${sq(f, tr)}`);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Lines: play out an engine line and describe what changed, from the mover's view.

// ---------------------------------------------------------------------------
// Tactics created by a move: pins, skewers and forks, computed from geometry.

const RAYS: Record<string, [number, number][]> = {
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
};
RAYS.q = [...RAYS.b, ...RAYS.r];

const article = (piece: string) => `the ${NAME[piece]}`;

/** A tactic on the board, with the squares a UI needs to draw it. */
export interface Tactic {
  kind: "pin" | "skewer" | "fork";
  by: Color; // side that created it
  attacker: string; // square of the attacking piece
  squares: string[]; // pin/skewer: [front, back]; fork: the targets
  text: string;
}

/** Pins and skewers by the slider on `from` (bishop, rook or queen). */
export function lineTactics(chess: Chess, from: Square): Tactic[] {
  const attacker = chess.get(from);
  if (!attacker || !RAYS[attacker.type]) return [];
  const out: Tactic[] = [];
  const by = attacker.color as Color;
  const who = sideName(by);
  const victim = sideName(other(by));
  for (const [df, dr] of RAYS[attacker.type]) {
    const hits: { square: Square; type: string; color: string }[] = [];
    let f = fileOf(from) + df;
    let r = rankOf(from) + dr;
    while (f >= 0 && f < 8 && r >= 1 && r <= 8 && hits.length < 2) {
      const p = chess.get(sq(f, r));
      if (p) hits.push({ square: sq(f, r), type: p.type, color: p.color });
      f += df;
      r += dr;
    }
    if (hits.length < 2) continue;
    const [front, back] = hits;
    if (front.color === attacker.color || back.color === attacker.color) continue;
    const base = { by, attacker: from, squares: [front.square, back.square] };
    if (back.type === "k") {
      out.push({ ...base, kind: "pin", text: `${who}'s ${NAME[attacker.type]} on ${from} pins ${victim}'s ${NAME[front.type]} on ${front.square} to the king on ${back.square}: the ${NAME[front.type]} cannot legally move off that line` });
    } else if (front.type === "k" || (VALUE[front.type] > VALUE[back.type] && VALUE[back.type] >= 3)) {
      out.push({ ...base, kind: "skewer", text: `${who}'s ${NAME[attacker.type]} on ${from} skewers ${victim}'s ${NAME[front.type]} on ${front.square}: when it moves, ${article(back.type)} on ${back.square} behind it can be taken` });
    } else if (VALUE[front.type] < VALUE[back.type] && VALUE[attacker.type] < VALUE[back.type]) {
      out.push({ ...base, kind: "pin", text: `${who}'s ${NAME[attacker.type]} on ${from} pins ${victim}'s ${NAME[front.type]} on ${front.square} to ${article(back.type)} on ${back.square}: if it moves, ${article(back.type)} is exposed` });
    }
  }
  return out;
}

/** A fork: the piece on `from` attacks two or more targets worth attacking (king, more valuable, or undefended). */
export function forkTargets(chess: Chess, from: Square): PieceRef[] {
  const attacker = chess.get(from);
  if (!attacker) return [];
  const victimColor = other(attacker.color as Color);
  return piecesOf(chess, victimColor).filter((p) => {
    if (p.piece === "p") return false;
    if (!chess.attackers(p.square as Square, attacker.color as Color).includes(from)) return false;
    return p.piece === "k" || VALUE[p.piece] > VALUE[attacker.type] || chess.attackers(p.square as Square, victimColor).length === 0;
  });
}

/** Every tactic that the piece now standing on `to` (usually the one that just moved) creates. */
export function findTactics(chess: Chess, mvSan: string, to: Square): Tactic[] {
  const p = chess.get(to);
  if (!p) return [];
  const out = lineTactics(chess, to);
  const targets = forkTargets(chess, to);
  if (targets.length >= 2)
    out.push({
      kind: "fork",
      by: p.color as Color,
      attacker: to,
      squares: targets.map((t) => t.square),
      text: `${sideName(p.color as Color)} ${mvSan} forks ${targets.map((t) => `${article(t.piece)} on ${t.square}`).join(" and ")}: both are attacked at once`,
    });
  return out;
}

/** The same, as sentences for the coach. */
export function tacticsOfMove(chess: Chess, mvSan: string, to: Square): string[] {
  return findTactics(chess, mvSan, to).map((t) => t.text);
}

const pawnWord = (n: number) => (Math.abs(n) === 1 ? "a pawn" : `${Math.abs(n)} pawns`);

function materialPhrase(swing: number): string | null {
  if (swing === 0) return null;
  const n = Math.abs(swing);
  const what = n >= 3 ? `${n} points` : pawnWord(n);
  return swing > 0 ? `comes out ${what} of material ahead (net +${n})` : `ends up ${what} of material down (net −${n})`;
}

function playOut(fen: string, uci: string[], minPlies: number, maxPlies: number) {
  const chess = new Chess(fen);
  const san: string[] = [];
  const used: string[] = [];
  const events: string[] = [];
  const lost: Record<Color, string[]> = { w: [], b: [] };
  for (const m of uci) {
    if (san.length >= maxPlies) break;
    let mv;
    try {
      mv = chess.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
    } catch {
      break;
    }
    san.push(mv.san);
    used.push(m);
    const who = sideName(mv.color as Color);
    if (mv.captured) {
      events.push(`${who} ${mv.san} captures the ${NAME[mv.captured]} on ${mv.to}`);
      lost[other(mv.color as Color)].push(NAME[mv.captured]);
    }
    if (mv.san.includes("+")) events.push(`${who} ${mv.san} gives check`);
    if (mv.promotion) events.push(`${who} promotes on ${mv.to}`);
    for (const t of tacticsOfMove(chess, mv.san, mv.to as Square)) events.push(`After ${mv.san}: ${t}`);
    // Stop once the position is quiet and we've shown enough moves.
    if (san.length >= minPlies && !mv.captured && !chess.inCheck()) break;
  }
  return { chess, san, used, events, lost };
}

function lossesNote(lost: Record<Color, string[]>): string | null {
  const list = (c: Color) => (lost[c].length ? lost[c].map((n) => `a ${n}`).join(", ") : "nothing");
  if (!lost.w.length && !lost.b.length) return null;
  return `Pieces captured in this line: White loses ${list("w")}; Black loses ${list("b")}`;
}

function structureNotes(before: SideFacts, after: SideFacts, who: string, ctx: { castledInLine: boolean; endgame: boolean }): string[] {
  const notes: string[] = [];
  const grew = (a: string[], b: string[]) => b.filter((x) => !a.includes(x));
  const iso = grew(before.pawns.isolated, after.pawns.isolated);
  if (iso.length) notes.push(`${who} gets an isolated pawn (${iso.join(", ")})`);
  if (after.pawns.doubled.length > before.pawns.doubled.length) notes.push(`${who} ends up with doubled pawns`);
  const passed = grew(before.pawns.passed, after.pawns.passed);
  if (passed.length) notes.push(`${who} gets a passed pawn (${passed.join(", ")})`);
  // King shelter matters in the middlegame; in endgames the king should be active.
  if (!ctx.endgame && after.kingShield < before.kingShield)
    notes.push(`${who}'s king loses pawn cover (shield ${before.kingShield}→${after.kingShield})`);
  if (ctx.castledInLine) notes.push(`${who} castles`);
  if (before.bishops.light + before.bishops.dark === 2 && after.bishops.light + after.bishops.dark < 2)
    notes.push(`${who} no longer has the bishop pair`);
  if (before.bishops.dark > 0 && after.bishops.dark === 0) notes.push(`${who} loses the dark-squared bishop`);
  if (before.bishops.light > 0 && after.bishops.light === 0) notes.push(`${who} loses the light-squared bishop`);
  return notes;
}

export function lineOutcome(
  label: LineOutcome["label"],
  rootFen: string,
  mover: Color,
  uci: string[],
  evalLine: EngineLine | undefined,
  rootFacts: PositionFacts,
): LineOutcome {
  const { chess, san, used, events, lost } = playOut(rootFen, uci, 4, 10);
  const endFacts = positionFacts(chess.fen());
  const me = mover;
  const them = other(mover);
  const balance = (f: PositionFacts) => f[me].material - f[them].material;
  const materialSwing = balance(endFacts) - balance(rootFacts);
  const notes: string[] = [...events];
  const ln = lossesNote(lost);
  if (ln) notes.push(ln);
  const mp = materialPhrase(materialSwing);
  if (mp) notes.push(`After this line ${sideName(me)} ${mp}`);
  const endgame = rootFacts.phase === "endgame";
  const castled = (c: Color) => san.some((m, i) => m.startsWith("O-O") && (i % 2 === 0 ? rootFacts.turn : other(rootFacts.turn)) === c);
  notes.push(...structureNotes(rootFacts[me], endFacts[me], sideName(me), { castledInLine: castled(me), endgame }));
  notes.push(...structureNotes(rootFacts[them], endFacts[them], sideName(them), { castledInLine: castled(them), endgame }));
  const dc = endFacts[me].centerControl - endFacts[them].centerControl;
  notes.push(`Center control at the end: ${sideName(me)} ${endFacts[me].centerControl} vs ${sideName(them)} ${endFacts[them].centerControl}${dc >= 3 ? ` (${sideName(me)} dominates the center)` : dc <= -3 ? ` (${sideName(them)} dominates the center)` : ""}`);
  if (chess.isCheckmate()) notes.push(`The line ends in checkmate`);

  const sign = me === "w" ? 1 : -1;
  return {
    label,
    firstMove: san[0] ?? "",
    sanLine: san,
    uciLine: used,
    evalCp: evalLine?.cp != null ? evalLine.cp * sign : null,
    mate: evalLine?.mate != null ? evalLine.mate * sign : null,
    endFacts,
    materialSwing,
    notes,
  };
}

// ---------------------------------------------------------------------------
// Facts about a single move the player made.

function describeReply(fenAfter: string, replyUci: string | undefined): string[] {
  if (!replyUci) return [];
  const chess = new Chess(fenAfter);
  let mv;
  try {
    mv = chess.move({ from: replyUci.slice(0, 2), to: replyUci.slice(2, 4), promotion: replyUci[4] });
  } catch {
    return [];
  }
  const notes: string[] = [];
  const who = sideName(mv.color as Color);
  if (mv.captured) notes.push(`${who} can take the ${NAME[mv.captured]} on ${mv.to} with ${mv.san}`);
  if (mv.san.includes("#")) notes.push(`${mv.san} is checkmate`);
  else if (mv.san.includes("+")) notes.push(`${mv.san} comes with check`);
  notes.push(...tacticsOfMove(chess, mv.san, mv.to as Square));
  return notes;
}

export function moveFacts(ply: Ply, a: PlyAnalysis, next: Ply | undefined, base: number | null): MoveFacts {
  const mover = ply.color;
  const before = positionFacts(ply.fenBefore);
  const afterChess = new Chess(ply.fenAfter);
  const beforeChess = new Chess(ply.fenBefore);
  const mv = beforeChess.move({ from: ply.uci.slice(0, 2), to: ply.uci.slice(2, 4), promotion: ply.uci[4] });

  const isTrade = !!mv.captured && !!next && next.uci.slice(2, 4) === mv.to && next.san.includes("x");
  const wasHanging = new Set(before[mover].hanging.map((h) => h.square));
  const leftHanging = hangingPieces(afterChess, mover).filter((h) => {
    if (wasHanging.has(h.square)) return false;
    // A piece that just captured something of equal or more value isn't "hung", it's a trade.
    if (h.square === mv.to && mv.captured && VALUE[mv.captured] >= VALUE[h.piece]) return false;
    return true;
  });

  const reply = a.evalAfter.lines[0];
  const playedUci = [ply.uci, ...(reply?.uci ?? [])];
  const lines: LineOutcome[] = [
    lineOutcome("played", ply.fenBefore, mover, playedUci, reply, before),
  ];
  const bestLine = a.evalBefore.lines[0];
  if (bestLine && !a.isBest) lines.push(lineOutcome("best", ply.fenBefore, mover, bestLine.uci, bestLine, before));
  const alt = a.evalBefore.lines.find((l, i) => i > 0 && l.uci[0] !== ply.uci);
  // Show a second good option only when it is nearly as strong as the best move:
  // it teaches that the position had a *plan*, not one magic move.
  if (alt && bestLine && !a.isBest && alt.cp !== null && bestLine.cp !== null && Math.abs(alt.cp - bestLine.cp) <= 40) {
    lines.push(lineOutcome("alternative", ply.fenBefore, mover, alt.uci, alt, before));
  }

  // ---- Pattern tags for the profile. Each one is backed by a measured difference. ----
  const tags: string[] = [];
  const played = lines[0];
  const best = lines.find((l) => l.label === "best");
  const bad = ["inaccuracy", "mistake", "blunder"].includes(a.classification);
  if (bad) {
    if (leftHanging.length && played.materialSwing <= -2) tags.push("hung-piece");
    if (best && best.materialSwing >= 2 && best.materialSwing - played.materialSwing >= 2) tags.push("missed-tactic");
    if (played.materialSwing <= -2 && !leftHanging.length) tags.push("allowed-tactic");
    if (best?.mate != null && best.mate > 0) tags.push("missed-mate");
    if (played.mate != null && played.mate < 0) tags.push("allowed-mate");
    if (mv.captured && isTrade && Math.abs(played.materialSwing) < 2) tags.push("premature-trade");
    if (best) {
      const me = mover;
      const pe = played.endFacts[me];
      const be = best.endFacts[me];
      if (before.phase !== "endgame" && (be.kingShield - pe.kingShield >= 1 || (be.castled && !pe.castled))) tags.push("king-safety");
      const structScore = (s: SideFacts) => s.pawns.isolated.length + s.pawns.doubled.length + s.pawns.backward.length - s.pawns.passed.length;
      if (structScore(pe) - structScore(be) >= 1) tags.push("pawn-structure");
      if (be.centerControl - pe.centerControl >= 2) tags.push("center-control");
      if (be.mobility - pe.mobility >= 6) tags.push("passive-pieces");
      if (pe.undevelopedMinors.length > be.undevelopedMinors.length) tags.push("development");
      for (const color of ["dark", "light"] as const) {
        const holes = (s: SideFacts) => s.weakSquares.filter((x) => (color === "dark") === isDarkSquare(x)).length;
        if (pe.bishops[color] === 0 && holes(pe) - holes(be) >= 1) tags.push(`${color}-square-weakness`);
      }
    }
    // Time tags are relative to the time control: 3s is slow in bullet and fast in rapid.
    const lowClock = ply.clockAfter !== null && !!base && ply.clockAfter < base * 0.1;
    const fastMove = Math.max(1, (base ?? 300) * 0.01);
    if (lowClock) tags.push("time-trouble");
    else if (ply.timeSpent !== null && ply.timeSpent < fastMove && a.classification !== "inaccuracy") tags.push("rushed");
    if (ply.timeSpent !== null && base && ply.timeSpent > base * 0.08) tags.push("overthinking");
    if (!tags.some((t) => !["rushed", "overthinking", "time-trouble"].includes(t))) tags.push("positional");
  }

  return {
    ply: ply.ply,
    mover,
    phase: before.phase,
    played: {
      san: ply.san,
      isCapture: !!mv.captured,
      isCheck: mv.san.includes("+") || mv.san.includes("#"),
      isCastle: mv.san.startsWith("O-O"),
      isTrade,
      pieceMoved: NAME[mv.piece],
      leftHanging,
      allowsThreat: reply?.san[0] ?? null,
      threatNotes: describeReply(ply.fenAfter, reply?.uci[0]),
    },
    before,
    lines,
    tags,
    timeSpent: ply.timeSpent,
    clockAfter: ply.clockAfter,
  };
}

/** A compact, model-friendly summary. Keeps prompts small and facts explicit. */
export function summarizeSide(s: SideFacts) {
  return {
    material: s.material,
    hanging: s.hanging.map((h) => `${NAME[h.piece]} ${h.square}`),
    isolated: s.pawns.isolated,
    doubled: s.pawns.doubled,
    passed: s.pawns.passed,
    backward: s.pawns.backward,
    king: s.kingSquare,
    castled: s.castled,
    kingShield: s.kingShield,
    openFilesNearKing: s.openFilesNearKing,
    centerControl: s.centerControl,
    undevelopedMinors: s.undevelopedMinors,
    mobility: s.mobility,
    bishops: s.bishops,
    weakSquares: s.weakSquares,
  };
}

// ---- What a move is for (quiet-position trainer) ----
export type MoveIdeaKind =
  | "mate" | "check" | "capture" | "trade" | "castle" | "defend" | "threat"
  | "pawn-break" | "restrict" | "improve" | "develop" | "king" | "pawn" | "reposition";
export interface MoveIdea { kind: MoveIdeaKind; text: string }

/**
 * The idea behind a move, read off the board (no engine, no AI): what it captures, defends, attacks,
 * opens, or how much it activates the piece. The first idea that applies wins.
 */
export function moveIdea(fen: string, uci: string): MoveIdea | null {
  const before = new Chess(fen);
  const me = before.turn() as Color;
  const them = other(me);
  const after = new Chess(fen);
  let mv;
  try {
    mv = after.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null;
  }
  const piece = NAME[mv.piece];
  if (mv.san.includes("#")) return { kind: "mate", text: "checkmate" };
  if (mv.san.includes("+")) return { kind: "check", text: `checks the king with the ${piece}` };
  if (mv.captured) {
    const gain = VALUE[mv.captured] - VALUE[mv.piece];
    return gain === 0 && mv.piece !== "p"
      ? { kind: "trade", text: `trades ${mv.piece === mv.captured ? `${NAME[mv.piece]}s` : `the ${piece} for the ${NAME[mv.captured]}`}` }
      : { kind: "capture", text: `takes the ${NAME[mv.captured]} on ${mv.to}` };
  }
  if (mv.flags.includes("k") || mv.flags.includes("q")) return { kind: "castle", text: "castles: king to safety, rook into play" };

  const looseBefore = hangingPieces(before, me);
  const looseAfter = hangingPieces(after, me);
  const saved = looseBefore.find((p) => p.square !== mv.from && !looseAfter.some((q) => q.square === p.square));
  if (saved) return { kind: "defend", text: `covers the loose ${NAME[saved.piece]} on ${saved.square}` };
  if (looseBefore.some((p) => p.square === mv.from) && !looseAfter.some((p) => p.square === mv.to)) {
    return { kind: "defend", text: `moves the attacked ${piece} to safety` };
  }

  if (mv.piece === "p" && pawnBreaks(fen, me).includes(`${mv.from}-${mv.to}`)) {
    return { kind: "pawn-break", text: `pawn break: ${mv.to} challenges their pawn chain and opens lines` };
  }

  const targetsBefore = hangingPieces(before, them).map((p) => p.square);
  const target = hangingPieces(after, them).find((p) => !targetsBefore.includes(p.square) && after.attackers(p.square as Square, me).includes(mv.to as Square));
  if (target) return { kind: "threat", text: `attacks the ${NAME[target.piece]} on ${target.square}` };

  const theirBefore = withTurn(fen, them)?.moves().length;
  const theirAfter = after.moves().length;
  const mobility = (c: Chess | null, s: string) => (c ? c.moves({ square: s as Square }).length : 0);
  const pieceBefore = mobility(withTurn(fen, me), mv.from);
  const pieceAfter = mobility(withTurn(after.fen(), me), mv.to);
  const homeRank = me === "w" ? "1" : "8";
  if ((mv.piece === "n" || mv.piece === "b") && mv.from[1] === homeRank) return { kind: "develop", text: `develops the ${piece}` };
  if (theirBefore !== undefined && theirBefore - theirAfter >= 5) {
    return { kind: "restrict", text: `restricts them: takes away ${theirBefore - theirAfter} of their moves` };
  }
  if (mv.piece !== "p" && mv.piece !== "k" && pieceAfter - pieceBefore >= 3) {
    return { kind: "improve", text: `activates the ${piece}: from ${pieceBefore} squares to ${pieceAfter}` };
  }
  if (mv.piece === "k") return { kind: "king", text: "brings the king closer to the action" };
  if (mv.piece === "p") return { kind: "pawn", text: `pawn to ${mv.to}: gains space` };
  return { kind: "reposition", text: `reroutes the ${piece} to ${mv.to}` };
}

// --------------------------------------------------------------------------
// Concept facts: positional ideas a mistake touched, read off the board. Each one compares the move
// played with Stockfish's move, so "your move did X, the better move did not" is always true.

export type ConceptId = "blocked-bishop" | "knight-rim" | "early-queen" | "king-center" | "same-piece-twice";

export interface ConceptFact {
  id: ConceptId;
  text: string; // one sentence, written by code, safe to show as-is
  squares: string[]; // squares worth highlighting on the board
  arrows: { from: string; to: string }[];
}

const DIAGONALS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

/** Squares a bishop on `from` sees: empty squares plus the first enemy piece on each diagonal. */
export function bishopReach(chess: Chess, from: string): string[] {
  const me = chess.get(from as Square)?.color;
  const out: string[] = [];
  for (const [df, dr] of DIAGONALS) {
    let f = fileOf(from) + df, r = rankOf(from) + dr;
    while (f >= 0 && f < 8 && r >= 1 && r <= 8) {
      const p = chess.get(sq(f, r));
      if (p && p.color === me) break;
      out.push(sq(f, r));
      if (p) break;
      f += df; r += dr;
    }
  }
  return out;
}

function knightReach(chess: Chess, from: string): number {
  const me = chess.get(from as Square)?.color;
  let n = 0;
  for (const [df, dr] of [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]) {
    const f = fileOf(from) + df, r = rankOf(from) + dr;
    if (f < 0 || f > 7 || r < 1 || r > 8) continue;
    if (chess.get(sq(f, r))?.color !== me) n++;
  }
  return n;
}

function playUciOn(fen: string, uci: string | null | undefined) {
  if (!uci) return null;
  const chess = new Chess(fen);
  try {
    const mv = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return { chess, mv };
  } catch {
    return null;
  }
}

const HOME_MINORS: Record<Color, Record<string, string>> = {
  w: { b1: "n", g1: "n", c1: "b", f1: "b" },
  b: { b8: "n", g8: "n", c8: "b", f8: "b" },
};

function undevelopedMinors(chess: Chess, color: Color): string[] {
  return Object.entries(HOME_MINORS[color]).filter(([s, t]) => {
    const p = chess.get(s as Square);
    return p?.color === color && p.type === t;
  }).map(([s]) => s);
}

/**
 * The positional concepts a move ran into, compared with Stockfish's move. Only call it for moves the
 * engine already judged as mistakes: the facts are true, the engine says they mattered.
 */
export function conceptFacts(fen: string, playedUci: string, bestUci: string | null): ConceptFact[] {
  const played = playUciOn(fen, playedUci);
  if (!played || playedUci === bestUci) return [];
  const best = playUciOn(fen, bestUci);
  const before = new Chess(fen);
  const me = before.turn() as Color;
  const { mv, chess: after } = played;
  const fullmove = Number(fen.split(" ")[5]) || 1;
  const out: ConceptFact[] = [];
  const isCastle = (m: { flags: string } | undefined) => !!m && (m.flags.includes("k") || m.flags.includes("q"));

  // 1. A bishop walled in by its own pawn (pawns can't step back out of the way): its view shrinks to a few
  // squares, while the best move keeps it open.
  if (mv.piece === "p") {
    for (const s of SQUARES) {
      const p = before.get(s);
      if (!p || p.color !== me || p.type !== "b" || s === mv.from) continue;
      const was = bishopReach(before, s).length;
      const now = after.get(s)?.type === "b" ? bishopReach(after, s).length : was;
      const withBest = best && best.mv.from !== s && best.chess.get(s)?.type === "b" ? bishopReach(best.chess, s).length : null;
      if (was - now >= 2 && now <= 4 && withBest !== null && withBest >= now + 2) {
        out.push({
          id: "blocked-bishop",
          text: `${mv.san} put a pawn on ${mv.to}, in front of your bishop on ${s}: it went from seeing ${was} squares to ${now}. After ${best!.mv.san} it would still see ${withBest}.`,
          squares: [s, mv.to],
          arrows: [],
        });
        break;
      }
    }
  }

  // 2. A knight to the edge of the board, where it covers half the squares it could.
  if (mv.piece === "n" && !mv.captured && (mv.to[0] === "a" || mv.to[0] === "h") && !(best?.mv.piece === "n" && /^[ah]/.test(best.mv.to))) {
    const was = knightReach(before, mv.from);
    const now = knightReach(after, mv.to);
    if (now < was) {
      out.push({
        id: "knight-rim",
        text: `${mv.san} took your knight from ${mv.from} (${was} squares) to the edge on ${mv.to} (${now} squares).`,
        squares: [mv.to],
        arrows: [{ from: mv.from, to: mv.to }],
      });
    }
  }

  // 3. The queen out early while minor pieces still sit at home.
  const home = undevelopedMinors(before, me);
  if (mv.piece === "q" && !mv.captured && fullmove <= 10 && home.length >= 2 && best?.mv.piece !== "q") {
    out.push({
      id: "early-queen",
      text: `${mv.san} moved your queen on move ${fullmove} while ${home.length} minor pieces (${home.join(", ")}) were still at home. ${best?.mv.san ?? "The engine's move"} gets on with development.`,
      squares: home,
      arrows: [{ from: mv.from, to: mv.to }],
    });
  }

  // 4. The king left in the center: the best move castles, or the played move gives up castling for good.
  const kingSq = SQUARES.find((s) => before.get(s)?.type === "k" && before.get(s)?.color === me)!;
  const rights = (fen.split(" ")[2] ?? "-").split("").filter((c) => (me === "w" ? c === c.toUpperCase() : c === c.toLowerCase()) && c !== "-");
  if (fullmove <= 25 && /^[de]/.test(kingSq) && rights.length && !isCastle(mv)) {
    if (isCastle(best?.mv)) {
      out.push({
        id: "king-center",
        text: `Your king was still on ${kingSq} on move ${fullmove}; ${best!.mv.san} would have castled it to safety.`,
        squares: [kingSq],
        arrows: [{ from: best!.mv.from, to: best!.mv.to }],
      });
    } else if (mv.piece === "k") {
      out.push({
        id: "king-center",
        text: `${mv.san} moved your king and gave up castling: it is stuck in the middle on ${mv.to}.`,
        squares: [mv.to],
        arrows: [{ from: mv.from, to: mv.to }],
      });
    }
  }

  // 5. The same piece again in the opening, while others wait at home (and it was not under attack).
  const attacked = before.attackers(mv.from as Square, other(me)).length > 0;
  const developsBest = best && (HOME_MINORS[me][best.mv.from] === best.mv.piece || isCastle(best.mv));
  if (fullmove <= 12 && ["n", "b", "q"].includes(mv.piece) && !mv.captured && !mv.san.includes("+") && !attacked
    && HOME_MINORS[me][mv.from] !== mv.piece && home.length >= 2 && developsBest && !out.some((c) => c.id === "early-queen")) {
    out.push({
      id: "same-piece-twice",
      text: `${mv.san} moved your ${NAME[mv.piece]} again on move ${fullmove}, with ${home.join(", ")} still undeveloped. ${best!.mv.san} brings a new piece into play.`,
      squares: home,
      arrows: [{ from: mv.from, to: mv.to }],
    });
  }
  return out;
}

// --------------------------------------------------------------------------
// Tactic motifs: what kind of tactic a (usually Stockfish's) move is, read off the board. Used to file
// missed tactics into drill decks ("missed forks", "missed pins"...). The first motif that applies wins.

export type MotifKind = "mate" | "fork" | "discovered" | "pin" | "skewer" | "free-piece" | "check";
/** `tactic` (fork, pin, skewer) and `line` (the attacking piece -> its target) are for drawing it on the board. */
export interface Motif { kind: MotifKind; text: string; squares: string[]; tactic?: Tactic; line?: [string, string] }

export function tacticMotif(fen: string, uci: string): Motif | null {
  const before = new Chess(fen);
  const me = before.turn() as Color;
  const them = other(me);
  const after = new Chess(fen);
  let mv;
  try {
    mv = after.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null;
  }
  const piece = NAME[mv.piece];
  const kingOf = (c: Color) => piecesOf(after, c).find((p) => p.piece === "k")!.square;
  if (mv.san.includes("#")) return { kind: "mate", text: `${mv.san} is checkmate`, squares: [mv.to, kingOf(them)], line: [mv.to, kingOf(them)] };

  const tactics = findTactics(after, mv.san, mv.to as Square).filter((t) => t.by === me);
  const fork = tactics.find((t) => t.kind === "fork");
  if (fork) return { kind: "fork", text: fork.text, squares: [mv.to, ...fork.squares], tactic: fork };

  // Discovered: the move opens a line for another piece, which now gives check or hits a valuable target.
  const king = piecesOf(after, them).find((p) => p.piece === "k")!;
  const checkers = after.inCheck() ? after.attackers(king.square as Square, me) : [];
  const discChecker = checkers.find((s) => s !== mv.to);
  if (discChecker) {
    return { kind: "discovered", text: `moving the ${piece} uncovers a check from the ${NAME[after.get(discChecker)!.type]} on ${discChecker}`, squares: [mv.from, discChecker, king.square], line: [discChecker, king.square] };
  }
  const hitBefore = new Set(piecesOf(before, them).filter((p) => p.piece !== "p" && p.piece !== "k")
    .flatMap((p) => before.attackers(p.square as Square, me).map((a) => `${a}>${p.square}`)));
  for (const p of piecesOf(after, them)) {
    if (p.piece === "p" || p.piece === "k") continue;
    for (const a of after.attackers(p.square as Square, me)) {
      if (a === mv.to || hitBefore.has(`${a}>${p.square}`)) continue;
      const by = after.get(a)!;
      const worth = VALUE[p.piece] > VALUE[by.type] || after.attackers(p.square as Square, them).length === 0;
      if (RAYS[by.type] && worth && VALUE[p.piece] >= 3) {
        return { kind: "discovered", text: `moving the ${piece} uncovers an attack by the ${NAME[by.type]} on ${a} against the ${NAME[p.piece]} on ${p.square}`, squares: [mv.from, a, p.square], line: [a, p.square] };
      }
    }
  }

  // Pins and skewers that matter: the pinned piece is a real piece (or pinned to the king), the piece
  // won behind a skewer is worth having (a minor piece or more, or a pawn about to promote).
  const line = tactics.find((t) => {
    const front = after.get(t.squares[0] as Square);
    const back = after.get(t.squares[1] as Square);
    if (!front || !back) return false;
    if (t.kind === "pin") return front.type !== "p";
    if (t.kind === "skewer") return VALUE[back.type] >= 3 || (back.type === "p" && (t.squares[1][1] === "2" || t.squares[1][1] === "7"));
    return false;
  });
  if (line) return { kind: line.kind as "pin" | "skewer", text: line.text, squares: [mv.to, ...line.squares], tactic: line };

  if (mv.captured) {
    const defended = before.attackers(mv.to as Square, them).length > 0;
    if (VALUE[mv.captured] > VALUE[mv.piece] || !defended) {
      return { kind: "free-piece", text: `the ${NAME[mv.captured]} on ${mv.to} was ${defended ? `worth more than the ${piece} taking it` : "undefended"}`, squares: [mv.to] };
    }
  }
  if (mv.san.includes("+")) return { kind: "check", text: `${mv.san} checks the king`, squares: [mv.to, king.square], line: [mv.to, king.square] };
  return null;
}

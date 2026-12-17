// Shared data shapes for Blindspot.
// Rule of the codebase: Stockfish decides what is good, our code decides what is
// true about a position, and Claude only explains facts it is handed.

import type { ChanceStats } from "./chances";

export type Color = "w" | "b";

export interface Ply {
  ply: number; // 1-based index into the game
  moveNumber: number; // full-move number
  color: Color; // who moved
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  clockAfter: number | null; // seconds remaining for the mover after this move
  timeSpent: number | null; // seconds spent on this move (null if unknown)
}

export interface Game {
  id: string; // chess.com game id (from URL) or a local id
  url: string;
  source: "chesscom" | "lichess" | "pgn";
  endTime: number; // unix seconds
  timeClass: string; // bullet | blitz | rapid | daily
  timeControl: string; // e.g. "300+2"
  rated: boolean;
  white: { username: string; rating: number; result: string };
  black: { username: string; rating: number; result: string };
  userColor: Color | null; // which side the profile owner played
  userResult: "win" | "loss" | "draw" | null;
  opening: string; // human readable opening name
  eco: string;
  pgn: string;
  plies: Ply[];
}

// A single engine candidate line from one position.
export interface EngineLine {
  uci: string[]; // principal variation in UCI
  san: string[]; // same line in SAN
  cp: number | null; // centipawns from WHITE's point of view
  mate: number | null; // mate in N from WHITE's point of view (+ = white mates)
}

export interface PositionEval {
  fen: string;
  depth: number;
  lines: EngineLine[]; // best first
}

export type Classification =
  | "best"
  | "excellent"
  | "good"
  | "book"
  | "inaccuracy"
  | "mistake"
  | "blunder"
  | "forced";

export interface PlyAnalysis {
  ply: number;
  color: Color;
  san: string;
  uci: string;
  evalBefore: PositionEval; // the position the mover faced
  evalAfter: PositionEval; // the position after the move (opponent to move)
  winBefore: number; // mover's win% before (0-100)
  winAfter: number; // mover's win% after
  winLoss: number; // winBefore - winAfter, clamped >= 0
  cpLoss: number; // centipawn loss from mover's view, capped
  classification: Classification;
  bestSan: string;
  bestUci: string;
  isBest: boolean;
}

export interface GameAnalysis {
  gameId: string;
  depth: number;
  engine: string;
  createdAt: number;
  plies: PlyAnalysis[];
  accuracy: { w: number; b: number };
  keyMoments: number[]; // plies worth reviewing for the user, most costly first
  // Pattern tags for the player's mistakes in this game (feeds the profile).
  moments: { ply: number; san: string; classification: Classification; phase: string; winLoss: number; tags: string[] }[];
}

// ---- Position facts: things that are TRUE about a position, computed by code ----

export interface PieceRef {
  square: string;
  piece: string; // p n b r q k
  color: Color;
}

export interface PawnStructure {
  isolated: string[];
  doubled: string[];
  passed: string[];
  backward: string[];
  islands: number;
}

export interface SideFacts {
  material: number; // in pawns (P=1, N/B=3, R=5, Q=9)
  pieces: Record<string, number>;
  hanging: PieceRef[]; // attacked and undefended, or attacked by a cheaper piece
  pawns: PawnStructure;
  kingSquare: string;
  castled: boolean;
  kingShield: number; // own pawns on the 2-3 squares in front of king (0-3)
  openFilesNearKing: string[];
  centerControl: number; // attacks on d4 e4 d5 e5
  undevelopedMinors: string[];
  mobility: number; // legal moves if it were this side's turn
  bishops: { light: number; dark: number };
  pawnsOnLight: number;
  pawnsOnDark: number;
  weakSquares: string[]; // holes in own half that no own pawn can ever cover
}

export interface PositionFacts {
  fen: string;
  turn: Color;
  inCheck: boolean;
  phase: "opening" | "middlegame" | "endgame";
  w: SideFacts;
  b: SideFacts;
  openFiles: string[];
  halfOpenFiles: { w: string[]; b: string[] };
}

export interface LineOutcome {
  label: "played" | "best" | "alternative";
  firstMove: string; // SAN
  sanLine: string[]; // the moves we actually played out (SAN)
  uciLine: string[];
  evalCp: number | null; // from mover's view at the root of the line
  mate: number | null; // from mover's view
  endFacts: PositionFacts;
  materialSwing: number; // mover's material change over the line (pawns)
  notes: string[]; // derived, human-readable facts (verified by code)
}

export interface MoveFacts {
  ply: number;
  mover: Color;
  phase: PositionFacts["phase"];
  played: {
    san: string;
    isCapture: boolean;
    isCheck: boolean;
    isCastle: boolean;
    isTrade: boolean; // captured and recaptured on the same square next move
    pieceMoved: string;
    leftHanging: PieceRef[]; // mover's pieces that became hanging after the move
    allowsThreat: string | null; // opponent's best reply in SAN
    threatNotes: string[]; // what that reply does (captures, checks, forks...)
  };
  before: PositionFacts;
  lines: LineOutcome[]; // played line first, then best, then any alternative
  tags: string[]; // pattern tags used for the player profile
  // Set when the opponent's previous move was a mistake that this move failed to punish (from Stockfish's numbers).
  opponentGift?: { san: string; winChanceGiven: number };
  timeSpent: number | null;
  clockAfter: number | null;
}

// ---- Explanations ----

export interface DemoStep {
  line: "played" | "best";
  plies: number; // how many moves of that line to show (1..line length)
  caption: string;
  highlight: string[]; // squares to highlight
  arrows: { from: string; to: string; color: "green" | "red" | "blue" | "yellow" }[];
}

export interface Explanation {
  ply: number;
  source: "claude" | "gemini" | "ollama" | "rules"; // "rules" = deterministic fallback, no AI used
  headline: string;
  whatWentWrong: string;
  whyBestIsBetter: string;
  theIdea: string; // the plan / concept to remember
  lesson: string; // one transferable takeaway
  personalNote: string | null; // tie-in to the player's history, if any
  demo: DemoStep[];
  tags: string[];
  // Move names in the text that our code could not find in any engine line or the
  // game itself. Shown to the user as a warning instead of silently trusted.
  unverifiedMoves: string[];
  model?: string;
}

// ---- Player profile ----

export interface OpeningStat {
  name: string; // opening family, e.g. "Vienna Game"
  variations: Record<string, number>; // full chess.com names -> games
  color: Color;
  games: number;
  wins: number;
  draws: number;
  losses: number;
}

export interface PlayerProfile {
  version: number; // bump PROFILE_VERSION in profile.ts when this shape changes
  username: string;
  updatedAt: number;
  games: number;
  currentRating: number; // median rating over the 100 most recent games (0 if unknown)
  lichessLevel: number; // the player's level on the Lichess scale, which Maia's models use (ratingScale.ts; 0 if unknown)
  byTimeClass: Record<string, { games: number; wins: number; draws: number; losses: number; avgRating: number }>;
  openings: OpeningStat[];
  results: { win: number; draw: number; loss: number };
  howGamesEnd: Record<string, number>; // e.g. "lost on time": 12
  time: {
    avgSecondsPerMove: Record<string, number>; // by phase
    timeTroubleRate: number; // share of games where user fell below 10% of base time
    lossesOnTime: number;
  };
  // Filled in as games get engine-reviewed:
  reviewedGames: number;
  mistakeTags: Record<string, number>; // tag -> count across reviewed games
  mistakesByPhase: Record<string, number>;
  chances: ChanceStats; // opponent mistakes in reviewed games, and how many the player punished
}

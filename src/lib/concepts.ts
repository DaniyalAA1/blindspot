// The ideas behind mistakes, written once by hand so every lesson teaches a principle you can carry
// to other positions (and often beyond chess). Which concept a mistake belongs to is decided by code
// (facts.ts tags and concept facts); nothing here is generated.
import type { ConceptId } from "./facts";

export type ConceptKey =
  | ConceptId
  | "loose-pieces" | "ignored-threat" | "forcing-moves" | "what-changed"
  | "king-shelter" | "pawn-moves" | "center" | "piece-activity" | "development" | "trades"
  | "color-complex" | "blunder-check" | "clock";

export interface Concept {
  key: ConceptKey;
  title: string; // the lesson's name
  icon: string;
  principle: string; // the rule in one line
  idea: string; // why it is true, in plain words, beyond this one position
  ask: string[]; // the questions to ask yourself at the board
}

export const CONCEPTS: Record<ConceptKey, Concept> = {
  "loose-pieces": {
    key: "loose-pieces", title: "Loose pieces drop off", icon: "🪶",
    principle: "A piece nobody defends is a piece your opponent can take for free.",
    idea: "Every piece you own is either protected or a target. Undefended pieces are where tactics start: one move that attacks two loose pieces wins one of them. It works like leaving your front door unlocked. Most days nothing happens, but you've made the job easy for anyone who checks.",
    ask: ["Which of my pieces are undefended after this move?", "Can any of them be attacked with tempo (with check, or along with a second target)?"],
  },
  "ignored-threat": {
    key: "ignored-threat", title: "Their move has a plan too", icon: "👀",
    principle: "Before you play your idea, find out what their last move wants.",
    idea: "Each move your opponent makes is a small threat or a step toward one. If you only look at your own plans, you're playing half the game. Strong players read the other side first, like a good driver who watches the other cars, not just their own lane.",
    ask: ["What does their last move attack or prepare?", "If I could pass, what would they play next?", "Does my move deal with that, or at least not make it worse?"],
  },
  "forcing-moves": {
    key: "forcing-moves", title: "Checks, captures, threats", icon: "⚔",
    principle: "Look at the forcing moves first: they leave your opponent the fewest answers.",
    idea: "A check, capture or direct threat narrows your opponent's choices to a few replies, which makes it possible to calculate. That's why tactics hide among forcing moves. Quiet moves give the opponent time; forcing moves spend it for them. Scan every check and capture before settling on a calm move.",
    ask: ["What are all my checks?", "What are all my captures?", "Which of my moves creates a threat they must answer?"],
  },
  "what-changed": {
    key: "what-changed", title: "Punish the mistake", icon: "🎯",
    principle: "When your opponent slips, the position changes. Look for what their move gave you.",
    idea: "Most games at club level are decided by who notices the other side's error. A mistake changes something: a piece becomes loose, a square stops being guarded, a line opens. If you keep following your earlier plan, the gift goes unopened. Treat each opponent move as news that might change your plans.",
    ask: ["What did their move stop defending?", "Is there a capture or check that works now but didn't before?", "Is my planned move still the best, or did their move change that?"],
  },
  "blocked-bishop": {
    key: "blocked-bishop", title: "Let your bishops see", icon: "🔭",
    principle: "A bishop is only as strong as its open diagonals. Don't build walls in front of it.",
    idea: "Your bishop can reach the far side of the board in a single move, but only along an open diagonal. Put your own pawns on that diagonal and it becomes a \"tall pawn\": still on the board, barely doing anything. Keep your pawns on the opposite colour to your bishop and point it at long, open diagonals. A piece is worth what it can reach.",
    ask: ["Which diagonal is my bishop using, and does this move block it?", "Are my pawns on the same colour as my bishop?", "Could I open the diagonal, or move the bishop to a better one?"],
  },
  "knight-rim": {
    key: "knight-rim", title: "A knight on the rim is dim", icon: "🐴",
    principle: "Knights are short-range pieces: on the edge they reach half the squares they could from the centre.",
    idea: "A centralized knight touches up to eight squares. On the rim it touches four, in a corner two. Being far from the action costs it twice: it attacks less, and it takes several moves to get back. Go to the edge only for a concrete reason (a target, a tactic) and expect to come back soon.",
    ask: ["How many squares does my knight reach after this move?", "What concrete job does it do there?", "Is there a central square that does the same job?"],
  },
  "early-queen": {
    key: "early-queen", title: "Develop before the queen", icon: "👑",
    principle: "Bring out knights and bishops first. An early queen gets chased, and every retreat is a lost move.",
    idea: "Your queen is your most valuable piece, so your opponent can attack it with cheap pieces and develop with each attack while you keep moving it. Like a team sending its star forward alone, it achieves little and has to keep running back. Develop the minor pieces and castle; the queen joins once there's a job for her.",
    ask: ["How many of my minor pieces are still at home?", "Can they develop with tempo by attacking my queen?"],
  },
  "king-center": {
    key: "king-center", title: "Castle before the centre opens", icon: "🏰",
    principle: "A king in the middle is in the line of fire. Castle early, especially when files are opening.",
    idea: "The centre is where the pawns get traded first, so it's where lines open first. A king on e1 or e8 then faces rooks and queens with nothing in between. Castling does two jobs in one move: it tucks the king behind pawns and brings a rook toward the centre. Delaying it is like leaving the scaffolding up while the storm rolls in.",
    ask: ["Can I castle now, and is there a reason not to?", "Which central files could open soon?"],
  },
  "same-piece-twice": {
    key: "same-piece-twice", title: "One move, one new piece", icon: "♞",
    principle: "In the opening, each move should bring a new piece into the game.",
    idea: "The opening is a race to get your army working. Moving the same piece twice without a reason leaves your other pieces at home while your opponent keeps adding fighters. Think of it as time: you each get the same number of moves, and spending two on one piece means one fewer piece in the fight.",
    ask: ["Which of my pieces haven't moved yet?", "Is there a concrete reason to move this piece again (it's attacked, or it wins something)?"],
  },
  "king-shelter": {
    key: "king-shelter", title: "Keep the king's walls", icon: "🛡",
    principle: "The pawns in front of your castled king are its walls. Every push leaves a hole that never closes.",
    idea: "Pawns can't move backward, so each pawn move near your king is permanent. A pushed pawn opens squares and diagonals that enemy pieces can use to get close. Move king-side pawns only for a clear reason, and remember the gaps you leave behind.",
    ask: ["Which pawn in front of my king does this move push?", "Which squares can enemy pieces now use near my king?"],
  },
  "pawn-moves": {
    key: "pawn-moves", title: "Pawns can't go back", icon: "♙",
    principle: "Every pawn move is permanent: think about the squares it gives up, not just the ones it takes.",
    idea: "A pawn advance gains space, but it also stops guarding the squares behind it. Pawns left isolated, doubled or backward become long-term targets your opponent can attack all game. Good pawn structure is like good foundations: invisible when it's right, and a problem everywhere when it isn't.",
    ask: ["Which squares will this pawn no longer guard?", "Does it leave a pawn with no neighbours to protect it?"],
  },
  center: {
    key: "center", title: "Fight for the centre", icon: "◎",
    principle: "Pieces in and aimed at the centre reach both sides of the board.",
    idea: "From the centre a piece can switch to either wing in one or two moves; from the side it's stuck on one front. Controlling d4, e4, d5 and e5 gives your pieces the best squares and denies them to your opponent. It's like holding the high ground: everything else becomes easier from there.",
    ask: ["Does this move add to or reduce my control of the central squares?", "Which central square does my opponent want, and can I take it away?"],
  },
  "piece-activity": {
    key: "piece-activity", title: "Active pieces win", icon: "⚡",
    principle: "A piece's value is what it can do. Put pieces where they reach the most squares and targets.",
    idea: "Material counts pieces; activity counts what they do. A rook on an open file or a knight on an outpost can be worth more than its point value, and a passive piece less. When there's no tactic, the best plan is often simply to improve your worst-placed piece.",
    ask: ["Which of my pieces is doing the least?", "Where would it reach more squares or attack something?"],
  },
  development: {
    key: "development", title: "Get everyone into the game", icon: "🚀",
    principle: "Pieces sitting at home can't help. Develop them before starting operations.",
    idea: "An attack with two pieces against a defence with five usually fails. In the opening and early middlegame, the side with more pieces in play gets to dictate. Before you go after something, count who's actually in the fight.",
    ask: ["Which of my pieces are still on their starting squares?", "Can I develop one of them with a threat?"],
  },
  trades: {
    key: "trades", title: "Trade with a purpose", icon: "⇄",
    principle: "Every trade should help you: swap your worst piece for their best, or simplify when you're ahead.",
    idea: "A trade isn't neutral. It removes one of your pieces and one of theirs, and changes who has the better remaining army. Trading your active piece for their passive one helps them. Ask what's left on the board after the exchange, not just whether it's equal.",
    ask: ["After this trade, whose remaining pieces are better?", "Am I trading off my best piece, or releasing pressure for free?"],
  },
  "color-complex": {
    key: "color-complex", title: "Guard your square colour", icon: "◩",
    principle: "Without the bishop of a colour, squares of that colour become holes your opponent can use.",
    idea: "Only bishops and pawns can control a square colour long term. Once a bishop is gone and your pawns sit on the other colour, enemy pieces can settle on those squares permanently, like a gap in a fence nobody's patrolling.",
    ask: ["Which bishop am I missing?", "Are my pawns covering those squares, or leaving them to my opponent?"],
  },
  "blunder-check": {
    key: "blunder-check", title: "One more look", icon: "⏸",
    principle: "Before you let go of the piece, take five seconds to check what it allows.",
    idea: "Fast moves aren't the problem. Skipped checks are. A short routine before each move catches most one-move blunders: what does my move leave undefended, and what's their most forcing reply? Pilots run a checklist on every take-off for the same reason: the routine catches what a confident glance misses.",
    ask: ["What does this move leave undefended?", "What's their most forcing reply: any check, capture or threat?"],
  },
  clock: {
    key: "clock", title: "Spend your time where it counts", icon: "⏱",
    principle: "Save time on simple moves so you have it for the critical ones.",
    idea: "The clock is a resource like material. Spending minutes on an obvious recapture leaves nothing for the moment that decides the game. Play quickly when the position is calm and the move is clear; slow down when there are captures, checks, or a big decision.",
    ask: ["Is this a critical moment (tactics, a big decision) or a routine move?", "How much time can I afford here given what's left?"],
  },
};

/** Pattern tags (facts.ts moveFacts) to concepts. */
const TAG_CONCEPT: Record<string, ConceptKey> = {
  "hung-piece": "loose-pieces",
  "allowed-tactic": "ignored-threat",
  "allowed-mate": "ignored-threat",
  "missed-tactic": "forcing-moves",
  "missed-mate": "forcing-moves",
  "missed-punish": "what-changed",
  "king-safety": "king-shelter",
  "pawn-structure": "pawn-moves",
  "center-control": "center",
  "passive-pieces": "piece-activity",
  development: "development",
  "premature-trade": "trades",
  "dark-square-weakness": "color-complex",
  "light-square-weakness": "color-complex",
  rushed: "blunder-check",
  "time-trouble": "clock",
  overthinking: "clock",
};

/**
 * When a mistake touches several ideas, the lesson it teaches best: concrete material problems first
 * (they decide games), then the specific positional ideas found on the board, then the general ones.
 */
export const CONCEPT_ORDER: ConceptKey[] = [
  "loose-pieces", "ignored-threat", "what-changed", "forcing-moves",
  "king-center", "early-queen", "same-piece-twice", "blocked-bishop", "knight-rim",
  "king-shelter", "development", "trades", "piece-activity", "pawn-moves", "center", "color-complex",
  "blunder-check", "clock",
];

/** The one concept a mistake is filed under, or null if it is only a vague "positional" slip. */
export function primaryConcept(tags: string[], conceptIds: ConceptId[]): ConceptKey | null {
  const have = new Set<ConceptKey>([...conceptIds, ...tags.map((t) => TAG_CONCEPT[t]).filter(Boolean)]);
  return CONCEPT_ORDER.find((k) => have.has(k)) ?? null;
}

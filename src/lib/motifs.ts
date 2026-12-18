// What each tactic motif is and the habit that finds it: the "why" card after a drill answer.
// Client-safe (types only). The motif itself is read off the board by facts.ts (tacticMotif).
import type { MotifKind } from "./facts";

export const MOTIF_LESSON: Record<MotifKind, { name: string; icon: string; idea: string; habit: string }> = {
  mate: { name: "Checkmate", icon: "♚", idea: "The king has no safe square left and the check can't be blocked or captured.", habit: "Before anything else, try every check: forcing moves first, even the ones that look like sacrifices." },
  fork: { name: "Fork", icon: "🍴", idea: "One piece attacks two targets at once; they can only save one.", habit: "Look for squares where one of your pieces would hit two of theirs, especially the king, queen and loose pieces." },
  discovered: { name: "Discovered attack", icon: "🔦", idea: "Moving one piece opens a line for the piece behind it, so two things happen in one move.", habit: "Notice when your piece is standing in front of your own bishop, rook or queen: moving it is an attack in itself." },
  pin: { name: "Pin", icon: "📌", idea: "The attacked piece can't move without exposing something more valuable behind it.", habit: "When two of their pieces share a line, see if a bishop, rook or queen can line up on them." },
  skewer: { name: "Skewer", icon: "🍢", idea: "A valuable piece is attacked and has to move, and the piece behind it falls.", habit: "When their king or queen stands in front of another piece on a line, attack the front one." },
  "free-piece": { name: "Free material", icon: "🎁", idea: "A piece that isn't defended enough can simply be taken.", habit: "Count attackers and defenders on every enemy piece. If it's hanging, take it, then check their reply." },
  check: { name: "Forcing check", icon: "✚", idea: "The check forces their answer and leads to winning something.", habit: "Checks are the most forcing moves: always look at each one and where it leads." },
};

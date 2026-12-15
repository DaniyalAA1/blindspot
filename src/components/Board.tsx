"use client";
import { Chessboard } from "react-chessboard";
import { ARROW_COLOR } from "@/lib/ui";

export interface BoardArrow {
  from: string;
  to: string;
  color: string;
}

export default function Board({
  fen,
  orientation,
  arrows = [],
  highlights = [],
  lastMove = null,
  lastMoveColor = "rgba(250, 204, 21, 0.45)",
}: {
  fen: string;
  orientation: "white" | "black";
  arrows?: BoardArrow[];
  highlights?: string[];
  lastMove?: { from: string; to: string } | null;
  lastMoveColor?: string;
}) {
  const squareStyles: Record<string, React.CSSProperties> = {};
  if (lastMove) {
    squareStyles[lastMove.from] = { background: lastMoveColor };
    squareStyles[lastMove.to] = { background: lastMoveColor };
  }
  for (const s of highlights) squareStyles[s] = { ...squareStyles[s], boxShadow: "inset 0 0 0 4px rgba(56, 189, 248, 0.9)" };
  return (
    <Chessboard
      options={{
        id: "review-board",
        position: fen,
        boardOrientation: orientation,
        allowDragging: false,
        allowDrawingArrows: true,
        arrows: arrows.map((a) => ({ startSquare: a.from, endSquare: a.to, color: ARROW_COLOR[a.color] ?? a.color })),
        squareStyles,
        darkSquareStyle: { backgroundColor: "#7c8b6f" },
        lightSquareStyle: { backgroundColor: "#e8e4d4" },
        animationDurationInMs: 250,
      }}
    />
  );
}

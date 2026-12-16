"use client";
import { defaultPieces } from "react-chessboard";

const FILES = "abcdefgh";

/** A small static board for thumbnails (no motion, no interaction). */
export default function MiniBoard({ fen, orientation = "white", className = "" }: { fen: string; orientation?: "white" | "black"; className?: string }) {
  const grid: (string | null)[][] = fen.split(" ")[0].split("/").map((row) => {
    const out: (string | null)[] = [];
    for (const ch of row) {
      if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) out.push(null);
      else out.push((ch === ch.toUpperCase() ? "w" : "b") + ch.toUpperCase());
    }
    return out;
  });
  const flip = orientation === "black";
  const cells = [];
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const r = flip ? 7 - y : y;
      const f = flip ? 7 - x : x;
      const piece = grid[r]?.[f];
      const dark = (f + (8 - r)) % 2 === 1;
      cells.push(
        <div key={`${FILES[f]}${8 - r}`} style={{ background: dark ? "var(--sq-dark)" : "var(--sq-light)" }}>
          {piece && defaultPieces[piece]?.({ svgStyle: { width: "100%", height: "100%" } })}
        </div>,
      );
    }
  return <div className={`grid grid-cols-8 grid-rows-8 aspect-square rounded overflow-hidden ${className}`}>{cells}</div>;
}

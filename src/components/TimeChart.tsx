"use client";
import type { Ply, PlyAnalysis } from "@/lib/types";
import { CLASS_STYLE } from "@/lib/ui";

// Seconds spent per move by the player, colored by move quality.
export default function TimeChart({ plies, analysis, color, onSelect }: { plies: Ply[]; analysis: PlyAnalysis[] | null; color: "w" | "b"; onSelect: (ply: number) => void }) {
  const mine = plies.filter((p) => p.color === color && p.timeSpent !== null);
  if (!mine.length) return <p className="text-xs text-zinc-500">No clock data for this game.</p>;
  const max = Math.max(...mine.map((p) => p.timeSpent!), 1);
  return (
    <div className="flex items-end gap-[2px] h-16">
      {mine.map((p) => {
        const a = analysis?.[p.ply - 1];
        const c = a ? CLASS_STYLE[a.classification].color : "#71717a";
        return (
          <button key={p.ply} title={`${p.moveNumber}. ${p.san}: ${p.timeSpent}s`} onClick={() => onSelect(p.ply)}
            className="flex-1 min-w-[3px] rounded-t hover:opacity-70" style={{ height: `${Math.max(4, (p.timeSpent! / max) * 100)}%`, background: c }} />
        );
      })}
    </div>
  );
}

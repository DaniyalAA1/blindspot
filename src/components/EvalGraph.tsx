"use client";
import { useState } from "react";
import type { Ply, PlyAnalysis } from "@/lib/types";
import { CLASS_STYLE, evalLabel, whiteWin } from "@/lib/ui";

// Win-chance graph for the whole game. Hover to preview a move, click to jump to it.
export default function EvalGraph({
  plies, moves, current, onSelect, focus,
}: {
  plies: PlyAnalysis[];
  moves?: Ply[];
  current: number;
  onSelect: (ply: number) => void;
  focus: "w" | "b" | null;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 600, H = 90;
  const n = plies.length;
  if (!n) return null;
  const x = (i: number) => (i / n) * W;
  const y = (pct: number) => H - (pct / 100) * H;
  const pts = [`0,${y(whiteWin(plies[0].evalBefore))}`, ...plies.map((p, i) => `${x(i + 1)},${y(whiteWin(p.evalAfter))}`)];
  const area = `M0,${H} L${pts.join(" L")} L${W},${H} Z`;
  const at = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return Math.max(0, Math.min(n, Math.round(((e.clientX - r.left) / r.width) * n)));
  };
  const h = hover !== null && hover > 0 ? plies[hover - 1] : null;
  const hm = hover !== null && hover > 0 ? moves?.[hover - 1] : undefined;
  return (
    <div className="relative" onMouseMove={(e) => setHover(at(e))} onMouseLeave={() => setHover(null)} onClick={(e) => onSelect(at(e))}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-20 rounded-xl bg-zinc-900/80 ring-1 ring-white/10 cursor-pointer block" preserveAspectRatio="none">
        <path d={area} fill="#e4e4e7" />
        <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke="#71717a" strokeDasharray="4 4" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        {plies.map((p, i) =>
          ["inaccuracy", "mistake", "blunder"].includes(p.classification) && (!focus || p.color === focus) ? (
            <circle key={i} cx={x(i + 1)} cy={y(whiteWin(p.evalAfter))} r={p.classification === "inaccuracy" ? 3 : 4.5} fill={CLASS_STYLE[p.classification].color} />
          ) : null,
        )}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="#a1a1aa" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
        <line x1={x(current)} x2={x(current)} y1={0} y2={H} stroke="#a78bfa" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
      {h && hm && (
        <div className="absolute -top-8 pointer-events-none px-2 py-0.5 rounded-md bg-zinc-950/95 border border-white/10 shadow-lg text-xs whitespace-nowrap -translate-x-1/2"
          style={{ left: `${Math.min(92, Math.max(8, (hover! / n) * 100))}%` }}>
          {hm.moveNumber}{hm.color === "w" ? "." : "…"} {hm.san}
          <span className="ml-1.5" style={{ color: CLASS_STYLE[h.classification].color }}>{CLASS_STYLE[h.classification].label}</span>
          <span className="ml-1.5 text-zinc-400">{evalLabel(h.evalAfter)}</span>
        </div>
      )}
    </div>
  );
}

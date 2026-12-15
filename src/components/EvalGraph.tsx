"use client";
import type { PlyAnalysis } from "@/lib/types";
import { CLASS_STYLE, whiteWin } from "@/lib/ui";

// Win-chance graph for the whole game. Click to jump to a move.
export default function EvalGraph({ plies, current, onSelect, focus }: { plies: PlyAnalysis[]; current: number; onSelect: (ply: number) => void; focus: "w" | "b" | null }) {
  const W = 600, H = 90;
  const n = plies.length;
  if (!n) return null;
  const x = (i: number) => (i / n) * W;
  const y = (pct: number) => H - (pct / 100) * H;
  const pts = [`0,${y(whiteWin(plies[0].evalBefore))}`, ...plies.map((p, i) => `${x(i + 1)},${y(whiteWin(p.evalAfter))}`)];
  const area = `M0,${H} L${pts.join(" L")} L${W},${H} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-20 rounded bg-zinc-800 cursor-pointer" preserveAspectRatio="none"
      onClick={(e) => {
        const r = (e.target as SVGElement).closest("svg")!.getBoundingClientRect();
        onSelect(Math.max(0, Math.min(n, Math.round(((e.clientX - r.left) / r.width) * n))));
      }}>
      <path d={area} fill="#e4e4e7" />
      <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke="#71717a" strokeDasharray="4 4" strokeWidth={1} />
      {plies.map((p, i) =>
        (p.classification === "mistake" || p.classification === "blunder") && (!focus || p.color === focus) ? (
          <circle key={i} cx={x(i + 1)} cy={y(whiteWin(p.evalAfter))} r={4} fill={CLASS_STYLE[p.classification].color} />
        ) : null,
      )}
      <line x1={x(current)} x2={x(current)} y1={0} y2={H} stroke="#38bdf8" strokeWidth={2} />
    </svg>
  );
}

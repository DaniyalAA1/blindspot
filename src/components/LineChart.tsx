"use client";
import { useId, useRef, useState } from "react";

// One series over months, as a thin line with a hover/keyboard crosshair and a readout. Months are
// evenly spaced (thin months are already left out upstream). Values and labels use text colours; the
// line alone carries the series colour.
export const SERIES = "#9a7bf5"; // validated on the dark panel surface (dataviz validator: all checks pass)

export interface ChartPoint { label: string; value: number | null; note?: string }

export default function LineChart({ points, format, height = 180, zeroBased = true, compact = false, title }: {
  points: ChartPoint[];
  format: (v: number) => string;
  height?: number;
  zeroBased?: boolean;
  compact?: boolean; // small multiple: no axis labels, a smaller readout
  title: string; // for screen readers
}) {
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<SVGSVGElement>(null);
  const id = useId();
  const W = 600;
  const H = height;
  const pad = compact ? { l: 4, r: 4, t: 6, b: 6 } : { l: 40, r: 16, t: 12, b: 26 };
  const vals = points.map((p) => p.value).filter((v): v is number => v !== null);
  if (vals.length < 2) return <p className="text-xs text-zinc-500">Not enough months yet.</p>;
  let lo = zeroBased ? 0 : Math.min(...vals);
  let hi = Math.max(...vals);
  if (!zeroBased) { const span = Math.max(1, hi - lo); lo -= span * 0.15; hi += span * 0.15; }
  if (hi === lo) hi = lo + 1;
  const x = (i: number) => pad.l + (i * (W - pad.l - pad.r)) / Math.max(1, points.length - 1);
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const path = points.map((p, i) => (p.value === null ? null : `${x(i)},${y(p.value)}`)).filter(Boolean).join(" L");
  const ticks = compact ? [] : [lo, (lo + hi) / 2, hi];
  const every = Math.ceil(points.length / 8);

  const pick = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const sx = ((clientX - r.left) / r.width) * W;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(x(i) - sx) < Math.abs(x(best) - sx)) best = i;
    setHover(best);
  };
  const last = points.length - 1;
  const shown = hover ?? null;
  const sp = shown !== null ? points[shown] : null;

  return (
    <div className="relative">
      <svg ref={box} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block touch-none outline-none focus-visible:ring-2 focus-visible:ring-violet-400/60 rounded"
        role="img" aria-labelledby={id} tabIndex={0}
        onPointerMove={(e) => pick(e.clientX)} onPointerLeave={() => setHover(null)}
        onFocus={() => setHover(last)} onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") { e.preventDefault(); setHover((h) => Math.max(0, (h ?? last) - 1)); }
          if (e.key === "ArrowRight") { e.preventDefault(); setHover((h) => Math.min(last, (h ?? last) + 1)); }
        }}>
        <title id={id}>{title}</title>
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="rgba(255,255,255,0.07)" strokeWidth={1} />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="fill-zinc-500" fontSize={11}>{format(t)}</text>
          </g>
        ))}
        {!compact && points.map((p, i) => ((i % every === 0 && last - i >= every) || i === last) && (
          <text key={p.label} x={x(i)} y={H - 6} textAnchor={i === 0 ? "start" : i === last ? "end" : "middle"} className="fill-zinc-500" fontSize={11}>{p.label}</text>
        ))}
        <path d={`M${path}`} fill="none" stroke={SERIES} strokeWidth={compact ? 2 : 2} strokeLinejoin="round" strokeLinecap="round" />
        {/* the latest month, labelled directly */}
        {points[last].value !== null && (
          <circle cx={x(last)} cy={y(points[last].value!)} r={compact ? 3 : 4} fill={SERIES} stroke="#151a31" strokeWidth={2} />
        )}
        {sp && sp.value !== null && (
          <g pointerEvents="none">
            <line x1={x(shown!)} x2={x(shown!)} y1={pad.t} y2={H - pad.b} stroke="rgba(255,255,255,0.35)" strokeWidth={1} />
            <circle cx={x(shown!)} cy={y(sp.value)} r={compact ? 3.5 : 5} fill={SERIES} stroke="#151a31" strokeWidth={2} />
          </g>
        )}
      </svg>
      {sp && sp.value !== null && (
        <div className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-md bg-zinc-950/95 border border-white/10 px-2 py-1 text-xs whitespace-nowrap shadow-lg"
          style={{ left: `${Math.min(88, Math.max(12, (x(shown!) / W) * 100))}%` }}>
          <b className="text-zinc-100">{format(sp.value)}</b> <span className="text-zinc-400">{sp.label}{sp.note ? ` · ${sp.note}` : ""}</span>
        </div>
      )}
    </div>
  );
}

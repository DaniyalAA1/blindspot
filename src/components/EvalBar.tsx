"use client";
export default function EvalBar({ whitePct, label, orientation }: { whitePct: number; label: string; orientation: "white" | "black" }) {
  const white = Math.max(3, Math.min(97, whitePct));
  const flip = orientation === "black";
  return (
    <div className="relative w-6 rounded-lg overflow-hidden bg-zinc-900 ring-1 ring-white/10 self-stretch" title={`Evaluation ${label}`}>
      <div
        className="absolute left-0 right-0 bg-zinc-100 transition-all duration-500"
        style={flip ? { top: 0, height: `${white}%` } : { bottom: 0, height: `${white}%` }}
      />
      <div className={`absolute left-0 right-0 text-[10px] font-bold text-center ${whitePct >= 50 !== flip ? "bottom-1 text-zinc-800" : "top-1 text-zinc-200"}`}>
        {label}
      </div>
    </div>
  );
}

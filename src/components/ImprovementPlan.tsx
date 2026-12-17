"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { PlanItem } from "@/lib/plan";

const ICON: Record<PlanItem["kind"], { icon: string; tint: string }> = {
  leak: { icon: "♘", tint: "from-red-500/25 text-red-200" },
  opening: { icon: "📉", tint: "from-amber-500/25 text-amber-200" },
  time: { icon: "⏱", tint: "from-sky-500/25 text-sky-200" },
  pattern: { icon: "◎", tint: "from-violet-500/25 text-violet-200" },
  scan: { icon: "⚙", tint: "from-emerald-500/20 text-emerald-200" },
  clock: { icon: "⚡", tint: "from-amber-500/25 text-amber-200" },
  chances: { icon: "⚔", tint: "from-orange-500/25 text-orange-200" },
  lesson: { icon: "🎓", tint: "from-lime-500/25 text-lime-200" },
};

/** "Your highest-ROI fixes": what to work on next, ranked from the player's own data. */
export default function ImprovementPlan({ username, version }: { username: string; version: number }) {
  const [items, setItems] = useState<PlanItem[] | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`/api/plan?username=${encodeURIComponent(username)}`).then((r) => r.json()).then((d) => { if (alive) setItems(Array.isArray(d) ? d : []); });
    return () => { alive = false; };
  }, [username, version]);
  if (!items?.length) return null;
  return (
    <section className="panel relative overflow-hidden p-5 space-y-4 animate-[fadeUp_450ms_ease-out_both]">
      <div className="absolute -top-24 right-10 w-72 h-72 rounded-full bg-sky-600/15 blur-3xl pointer-events-none" />
      <div className="relative">
        <h2 className="font-display text-2xl font-semibold tracking-tight">Your highest-ROI fixes</h2>
        <p className="text-sm text-zinc-400">Ranked by how many points each costs you across your games. Start at the top.</p>
      </div>
      <ol className="relative grid md:grid-cols-2 gap-3">
        {items.map((it, i) => (
          <li key={i} className="flex gap-3 rounded-xl bg-white/[0.03] border border-white/5 p-3.5 hover:border-white/15 transition-colors">
            <span className={`grid place-items-center w-10 h-10 shrink-0 rounded-lg bg-gradient-to-br ${ICON[it.kind].tint} to-transparent text-lg`}>{ICON[it.kind].icon}</span>
            <div className="min-w-0 space-y-1">
              <div className="flex items-start gap-2">
                <span className="text-xs font-bold text-zinc-500 mt-0.5">{i + 1}</span>
                <h3 className="text-sm font-semibold leading-snug">{it.title}</h3>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">{it.detail}</p>
              <div className="flex flex-wrap gap-x-4">
                <Link href={it.href} className="inline-block text-xs font-semibold text-violet-300 hover:text-violet-200">{it.cta} →</Link>
                {it.drill && <Link href={`/drills/${encodeURIComponent(username)}?deck=${encodeURIComponent(it.drill)}`} className="inline-block text-xs font-semibold text-rose-300 hover:text-rose-200">🎯 Targeted drill →</Link>}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

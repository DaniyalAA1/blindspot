"use client";
// Player page: the three drills with the highest return right now, one click from starting.
import Link from "next/link";
import { useEffect, useState } from "react";
import type { DrillsOverview } from "@/lib/drillData";
import { localDay } from "@/lib/drills";

export default function TopDrills({ username, version }: { username: string; version: number }) {
  const [data, setData] = useState<DrillsOverview | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`/api/drills?username=${encodeURIComponent(username)}`).then((r) => (r.ok ? r.json() : null)).then((d) => { if (alive) setData(d); });
    return () => { alive = false; };
  }, [username, version]);
  if (!data || !data.top?.length) return null;
  const u = encodeURIComponent(username);
  const top = data.top.map((id) => data.decks.find((d) => d.id === id)!).filter(Boolean);
  const todayIso = localDay();
  const week = data.week ? { perDay: data.week.perDay, done: data.week.days.find((d) => d.date === todayIso)?.n ?? 0 } : null;
  const todayDeck = data.week && data.week.today !== "mix" ? data.decks.find((d) => d.id === data.week!.today) : null;
  return (
    <section className="panel p-5 space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight">🎯 Your top drills</h2>
          <p className="text-sm text-zinc-400">Positions from your own games where you lose the most points right now, one per area.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {week && (
            <Link href={`/drills/${u}?deck=today`} className="btn-primary px-4 py-2 text-sm" title="This week's plan: one focus area a day, all three on Sunday">
              ▶ Today&apos;s drill{todayDeck ? `: ${todayDeck.icon} ${todayDeck.title}` : ": all three"}{week.done ? ` · ${week.done}/${week.perDay}` : ""}
            </Link>
          )}
          <Link href={`/drills/${u}?deck=top`} className={week ? "px-4 py-2 rounded-lg text-sm bg-white/5 border border-white/10 hover:bg-white/10" : "btn-primary px-4 py-2 text-sm"}>▶ Drill all three</Link>
          <Link href={`/drills/${u}`} className="px-4 py-2 rounded-lg text-sm bg-white/5 border border-white/10 hover:bg-white/10">All {data.decks.length} drills</Link>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
        {top.map((d, i) => {
          const per100 = data.recentGames >= 10 ? Math.round((d.stats.recentPoints / data.recentGames) * 1000) / 10 : null;
          return (
            <Link key={d.id} href={`/drills/${u}?deck=${encodeURIComponent(d.id)}`}
              className="rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.06] hover:border-rose-400/40 px-3 py-2.5 transition-colors">
              <div className="text-xs text-zinc-500">#{i + 1}</div>
              <div className="font-semibold">{d.icon} {d.title}</div>
              <div className="text-xs text-zinc-400">{per100 !== null ? `${per100} pts per 100 games lately` : `${d.stats.points} pts lost`} · {d.stats.positions.toLocaleString()} positions</div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

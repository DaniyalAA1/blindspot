"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { BackfillStatus } from "@/lib/backfill";
import type { MonthPoint, Rates, Trend } from "@/lib/progress";
import { TAG_LABEL } from "@/lib/ui";
import LineChart, { type ChartPoint } from "./LineChart";

interface Series { key: string; overall: number; then: number | null; now: number | null; trend: Trend | null; points: number[] }
interface Payload {
  timeClasses: { key: string; games: number }[];
  reviewed: number;
  months: MonthPoint[];
  comparison: { now: Rates & { from: number; to: number }; then: Rates & { from: number; to: number }; label: string } | null;
  patterns: Series[];
  phases: Series[];
}

const monthName = (m: string, year = false) =>
  new Date(`${m}-15T00:00:00Z`).toLocaleString("en", { month: "short", year: year ? "numeric" : undefined, timeZone: "UTC" });
const dateName = (t: number) => new Date(t * 1000).toLocaleString("en", { month: "short", year: "numeric" });
const PHASE: Record<string, string> = { opening: "Opening", middlegame: "Middlegame", endgame: "Endgame" };

// Trends always ship with an icon and a word, never colour alone.
const TREND: Record<Trend, { icon: string; word: string; cls: string }> = {
  better: { icon: "▼", word: "Improving", cls: "text-emerald-300 bg-emerald-500/10 border-emerald-400/25" },
  worse: { icon: "▲", word: "More often", cls: "text-red-300 bg-red-500/10 border-red-400/25" },
  same: { icon: "■", word: "About the same", cls: "text-zinc-300 bg-white/5 border-white/10" },
};

function TrendBadge({ trend }: { trend: Trend }) {
  const t = TREND[trend];
  return <span className={`shrink-0 whitespace-nowrap inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded border ${t.cls}`}><span aria-hidden>{t.icon}</span>{t.word}</span>;
}

function Tile({ title, now, then, fmt, higherIsBetter, label }: { title: string; now: number | null; then: number | null; fmt: (v: number) => string; higherIsBetter: boolean; label: string }) {
  let trend: Trend | null = null;
  if (now !== null && then !== null) {
    const d = now - then;
    const small = higherIsBetter ? Math.abs(d) < 1 : Math.abs(d) < 0.05 || Math.abs(d) < 0.1 * Math.max(now, then);
    trend = small ? "same" : (d > 0) === higherIsBetter ? "better" : "worse";
  }
  const t = trend && { ...TREND[trend], word: trend === "better" ? "Better" : trend === "worse" ? "Worse" : "About the same", icon: trend === "same" ? "■" : (now! > then!) ? "▲" : "▼" };
  return (
    <div className="panel p-4">
      <div className="text-xs uppercase tracking-[0.12em] text-zinc-500">{title}</div>
      <div className="font-display text-3xl font-semibold mt-1">{now === null ? "–" : fmt(now)}</div>
      <div className="text-xs text-zinc-400 mt-1">{then === null ? "" : `${fmt(then)} ${label}`}</div>
      {t && <span className={`mt-2 inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded border ${t.cls}`}><span aria-hidden>{t.icon}</span>{t.word}</span>}
    </div>
  );
}

export default function ProgressClient({ username }: { username: string }) {
  const [tc, setTc] = useState("");
  const [data, setData] = useState<Payload | null>(null);
  const [loadedTc, setLoadedTc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [table, setTable] = useState(false);
  const [review, setReview] = useState<BackfillStatus | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/progress?username=${encodeURIComponent(username)}${tc ? `&tc=${tc}` : ""}`)
      .then(async (r) => {
        const d = await r.json();
        if (!alive) return;
        if (!r.ok) setError(d.error ?? "Could not load progress");
        else { setData(d); setLoadedTc(tc); }
      })
      .catch((e) => alive && setError(String(e)));
    fetch(`/api/backfill?username=${encodeURIComponent(username)}`).then((r) => r.json()).then((d) => { if (alive && !d.error) setReview(d); }).catch(() => {});
    return () => { alive = false; };
  }, [username, tc]);

  if (error) return <div className="p-8 text-red-400">{error}</div>;
  if (!data) return <div className="p-8 text-zinc-400 animate-pulse">Counting your games…</div>;
  const loading = loadedTc !== tc;
  const months = data.months;
  const pts = (f: (m: MonthPoint) => number | null, note = true): ChartPoint[] =>
    months.map((m) => ({ label: monthName(m.month, true), value: f(m), note: note ? `${m.games} games` : undefined }));
  const c = data.comparison;
  const coverage = review && review.eligible ? Math.round((review.reviewed / review.eligible) * 100) : null;

  return (
    <div className="w-full max-w-6xl mx-auto px-4 py-8 space-y-6">
      <header className="flex flex-wrap items-center gap-3">
        <Link href={`/player/${username}`} className="px-3 py-1 rounded-full bg-white/5 border border-white/10 text-sm text-zinc-300 hover:text-white hover:bg-white/10">← {username}</Link>
        <h1 className="font-display text-3xl font-semibold tracking-tight">Are you improving?</h1>
      </header>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Time control">
        {[{ key: "", games: data.timeClasses.reduce((a, b) => a + b.games, 0) }, ...data.timeClasses].map((t) => (
          <button key={t.key || "all"} onClick={() => setTc(t.key)} aria-pressed={tc === t.key}
            className={`px-3 py-1.5 rounded-lg text-sm border transition-colors ${tc === t.key ? "bg-violet-500/25 border-violet-400/60 text-white" : "bg-white/5 border-white/10 hover:bg-white/10 text-zinc-300"}`}>
            {t.key ? t.key[0].toUpperCase() + t.key.slice(1) : "All games"} <span className="text-zinc-500">{t.games}</span>
          </button>
        ))}
        {loading && <span className="text-xs text-zinc-500 animate-pulse">updating…</span>}
        <span className="ml-auto text-xs text-zinc-500">
          {data.reviewed.toLocaleString()} reviewed games
          {coverage !== null && coverage < 100 && <> · the whole-history review is {coverage}% done{review?.state === "running" ? " and still running: older months fill in as it goes" : ""}</>}
        </span>
      </div>

      {data.reviewed === 0 ? (
        <p className="panel p-6 text-zinc-300">No reviewed games yet. Start “Review your whole history” on your <Link className="underline" href={`/player/${username}`}>player page</Link>, and this page fills in.</p>
      ) : (
        <>
          {c ? (
            <section className="space-y-2">
              <p className="text-sm text-zinc-400">
                Your last 90 days ({dateName(c.now.from)} to {dateName(c.now.to)}, {c.now.games} games) against {c.label} ({dateName(c.then.from)} to {dateName(c.then.to)}, {c.then.games} games).
              </p>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <Tile title="Accuracy" now={c.now.accuracy} then={c.then.accuracy} fmt={(v) => `${v.toFixed(1)}%`} higherIsBetter label={c.label} />
                <Tile title="Costly mistakes per game" now={c.now.mistakes} then={c.then.mistakes} fmt={(v) => v.toFixed(2)} higherIsBetter={false} label={c.label} />
                <Tile title="Blunders per game" now={c.now.blunders} then={c.then.blunders} fmt={(v) => v.toFixed(2)} higherIsBetter={false} label={c.label} />
                <Tile title="Missed punishments per game" now={c.now.tags["missed-punish"] ?? 0} then={c.then.tags["missed-punish"] ?? 0} fmt={(v) => v.toFixed(2)} higherIsBetter={false} label={c.label} />
              </div>
            </section>
          ) : (
            <p className="text-sm text-zinc-400">Not enough reviewed games yet to compare your last 90 days with an earlier stretch (15 games on each side).</p>
          )}

          <div className="grid lg:grid-cols-2 gap-4">
            <section className="panel p-4 space-y-2">
              <h2 className="font-semibold">Accuracy by month</h2>
              <LineChart title="Accuracy by month" points={pts((m) => m.accuracy)} format={(v) => `${v.toFixed(1)}%`} zeroBased={false} />
            </section>
            <section className="panel p-4 space-y-2">
              <h2 className="font-semibold">Costly mistakes per game <span className="text-xs font-normal text-zinc-500">(10+ points of win chance)</span></h2>
              <LineChart title="Costly mistakes per game by month" points={pts((m) => m.mistakes)} format={(v) => v.toFixed(2)} />
            </section>
          </div>

          <section className="space-y-3">
            <div className="flex flex-wrap items-baseline gap-2">
              <h2 className="font-display text-xl font-semibold">Your patterns, month by month</h2>
              <span className="text-xs text-zinc-500">mistakes of each kind per game; lower is better{c ? `; the badge compares your last 90 days with ${c.label}` : ""}</span>
              <Link href={`/lessons/${username}`} className="ml-auto text-sm text-violet-300 hover:text-white">🎓 Lessons for these →</Link>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {data.patterns.map((p) => <Multiple key={p.key} s={p} name={TAG_LABEL[p.key] ?? p.key} months={months} />)}
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold">Where in the game <span className="text-xs font-sans font-normal text-zinc-500">mistakes per game by phase</span></h2>
            <div className="grid sm:grid-cols-3 gap-3">
              {data.phases.map((p) => <Multiple key={p.key} s={p} name={PHASE[p.key] ?? p.key} months={months} />)}
            </div>
          </section>

          <section className="space-y-2">
            <button onClick={() => setTable((t) => !t)} className="text-sm text-zinc-400 underline">{table ? "Hide" : "Show"} the numbers as a table</button>
            {table && (
              <div className="panel p-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-zinc-500 text-left">
                    <tr><th className="font-normal py-1">Month</th><th className="font-normal">Games</th><th className="font-normal">Accuracy</th><th className="font-normal">Costly mistakes / game</th><th className="font-normal">Blunders / game</th>
                      {data.patterns.slice(0, 4).map((p) => <th key={p.key} className="font-normal">{TAG_LABEL[p.key] ?? p.key}</th>)}</tr>
                  </thead>
                  <tbody>
                    {[...months].reverse().map((m) => (
                      <tr key={m.month} className="border-t border-white/5">
                        <td className="py-1">{monthName(m.month, true)}</td><td>{m.games}</td><td>{m.accuracy?.toFixed(1) ?? "–"}%</td><td>{m.mistakes.toFixed(2)}</td><td>{m.blunders.toFixed(2)}</td>
                        {data.patterns.slice(0, 4).map((p) => <td key={p.key}>{(m.tags[p.key] ?? 0).toFixed(2)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-xs text-zinc-500">Every number comes from Stockfish&apos;s reviews of your games (most at depth 12). Months with fewer than 5 reviewed games are left out.</p>
          </section>
        </>
      )}
    </div>
  );
}

function Multiple({ s, name, months }: { s: Series; name: string; months: MonthPoint[] }) {
  return (
    <div className="panel p-3 space-y-1.5">
      <div className="flex items-start justify-between gap-2">
        <div className="text-sm font-semibold leading-tight">{name}</div>
        {s.trend && <TrendBadge trend={s.trend} />}
      </div>
      <div className="text-xs text-zinc-400">
        {s.now !== null && s.then !== null ? <><b className="text-zinc-100">{s.now.toFixed(2)}</b> per game now, {s.then.toFixed(2)} before</> : <><b className="text-zinc-100">{s.overall.toFixed(2)}</b> per game</>}
      </div>
      <LineChart compact height={70} title={`${name} per game by month`} format={(v) => `${v.toFixed(2)} / game`}
        points={months.map((m, i) => ({ label: monthName(m.month, true), value: s.points[i] }))} />
    </div>
  );
}

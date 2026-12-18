"use client";
import { DEMO } from "@/lib/demo";
import Link from "next/link";
import { useEffect, useState } from "react";
import { REFRESHED } from "./RefreshBanner";
import TrainRunner from "./TrainRunner";
import type { ClockReport, JudgedThink, ThinkStats } from "@/lib/clock";
import type { TrainItem } from "@/lib/training";
import { readNdjson } from "@/lib/ui";

const KIND_LABEL: Record<string, { title: string; sub: string }> = {
  opportunity: { title: "One strong move to find", sub: "Stockfish's move was clearly better than anything else" },
  attack: { title: "Attacking", sub: "your pieces bear down on the enemy king" },
  defense: { title: "Defending", sub: "their pieces bear down on yours" },
  quiet: { title: "Quiet", sub: "no direct pressure on either king" },
};
const TYPE_STYLE: Record<JudgedThink["bestType"], { label: string; cls: string }> = {
  check: { label: "Check", cls: "bg-red-500/15 text-red-200 border-red-400/30" },
  capture: { label: "Capture", cls: "bg-amber-500/15 text-amber-200 border-amber-400/30" },
  threat: { label: "Threat", cls: "bg-violet-500/15 text-violet-200 border-violet-400/30" },
  quiet: { label: "Quiet move", cls: "bg-sky-500/15 text-sky-200 border-sky-400/30" },
};
const rate = (s: ThinkStats) => (s.n ? Math.round((s.good / s.n) * 100) : 0);


export default function ClockLab({ username }: { username: string }) {
  const [report, setReport] = useState<ClockReport | null>(null);
  const [insights, setInsights] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const on = () => setVersion((v) => v + 1);
    window.addEventListener(REFRESHED, on);
    return () => window.removeEventListener(REFRESHED, on);
  }, []);

  useEffect(() => {
    let alive = true;
    fetch(`/api/clock?username=${encodeURIComponent(username)}`).then((r) => r.json()).then((d) => {
      if (!alive) return;
      setReport(d.report);
      setInsights(d.insights ?? []);
      setLoaded(true);
    });
    return () => { alive = false; };
  }, [username, version]);

  const scan = async (games: number) => {
    setError(null);
    setProgress({ done: 0, total: 1 });
    const res = await fetch("/api/clock/scan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, games }) });
    if (!res.ok) { setProgress(null); return setError((await res.json()).error); }
    await readNdjson(res, (m) => {
      if (m.type === "progress") setProgress({ done: m.done as number, total: m.total as number });
      if (m.type === "done") { setReport(m.report as ClockReport); setInsights(m.insights as string[]); }
      if (m.type === "error") setError(m.message as string);
    });
    setProgress(null);
  };

  return (
    <div className="w-full max-w-[1400px] mx-auto px-4 py-6 space-y-6">
      <header className="animate-[fadeUp_400ms_ease-out_both]">
        <Link href={`/player/${username}`} className="text-sm text-zinc-400 hover:text-white">← {username}</Link>
        <h1 className="font-display text-4xl font-semibold tracking-tight mt-1">Clock lab</h1>
        <p className="text-zinc-400 mt-1 max-w-2xl">
          Where your clock goes, whether your long thinks actually find better moves, and a trainer that builds the instinct to
          spot strong moves <b className="text-zinc-200">fast</b>, from positions in your own games.
        </p>
      </header>

      {loaded && !report && !progress && (
        <section className="panel p-6 space-y-3 max-w-2xl">
          <h2 className="font-display text-2xl font-semibold">Judge your long thinks</h2>
          <p className="text-sm text-zinc-300">
            Blindspot finds every move where you thought much longer than usual for that time control, sorts the positions into
            attacking, defending and quiet, and has Stockfish check whether the extra time found the right move. A sample of your
            normal-speed moves is checked too, so you can compare.
          </p>
          {!DEMO && <button onClick={() => scan(200)} className="btn-primary px-5 py-2">Analyze my last 200 games</button>}
          <p className="text-xs text-zinc-500">About a minute or two the first time; cached after that.</p>
        </section>
      )}
      {progress && (
        <div className="panel p-5 space-y-2 max-w-2xl">
          <p className="text-sm text-zinc-300">Stockfish is judging your long thinks… {progress.done}/{progress.total} positions</p>
          <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden"><div className="h-full bg-gradient-to-r from-violet-500 to-sky-400 transition-all" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} /></div>
        </div>
      )}
      {error && <p className="panel p-4 text-red-300 text-sm">{error}</p>}

      {report && (
        <>
          {insights.length > 0 && (
            <section className="grid md:grid-cols-2 gap-3 animate-[fadeUp_400ms_ease-out_both]">
              {insights.map((t, i) => (
                <p key={i} className={`panel p-4 text-sm leading-relaxed ${i === 0 ? "md:col-span-2 text-base text-white border-violet-400/30" : "text-zinc-200"}`}>{t}</p>
              ))}
            </section>
          )}

          <Round username={username} source="clock" title="Spot it fast"
            blurb="Rounds of 10 positions from your games where a strong move was there and you missed it. Ones you missed before come first; solved ones come back later and later." />
          <Round username={username} source="quiet" title="Pick a plan"
            blurb="Quiet positions where you thought long and still went wrong. Pick from a few candidate moves, each with the idea behind it, against the clock. The skill: rule out what loses something, then play." />
          <LongThinkTrend monthly={report.monthly} />

          <section className="space-y-3">
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-tight">Do your long thinks pay off?</h2>
              <p className="text-sm text-zinc-400">
                Share of moves within 5% of Stockfish&apos;s best, for long thinks and normal-speed moves. A long think for you:{" "}
                {Object.values(report.thresholds).sort((a, b) => b.games - a.games).slice(0, 3).map((t) => `${t.long}s+ in ${t.timeControl} (your usual ${t.median}s)`).join(", ")}.
              </p>
            </div>
            <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {(["opportunity", "attack", "defense", "quiet"] as const).map((k) => {
                const s = report.stats[k];
                return (
                  <div key={k} className="panel p-4 space-y-3">
                    <div>
                      <h3 className="font-semibold">{KIND_LABEL[k].title}</h3>
                      <p className="text-xs text-zinc-500">{KIND_LABEL[k].sub}</p>
                    </div>
                    {([["Long thinks", s.long, "from-violet-500 to-fuchsia-400"], ["Normal speed", s.normal, "from-sky-500 to-cyan-300"]] as const).map(([label, st, grad]) => (
                      <div key={label}>
                        <div className="flex justify-between text-xs"><span className="text-zinc-300">{label}</span><span className="text-zinc-400">{st.n ? `${rate(st)}% good · ${st.n} moves` : "no data"}</span></div>
                        <div className="h-2 mt-1 rounded-full bg-zinc-800 overflow-hidden"><div className={`h-full rounded-full bg-gradient-to-r ${grad}`} style={{ width: `${rate(st)}%` }} /></div>
                      </div>
                    ))}
                    {s.long.n > 0 && <p className="text-xs text-zinc-500">{Math.round(s.long.secs / 60)} min on long thinks · {s.long.mistakes} ended in a mistake</p>}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="space-y-3">
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-tight">What the moves you missed were</h2>
              <p className="text-sm text-zinc-400">The {report.cct.missed} strong moves you missed in attacking positions or with one clear best move.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(["check", "capture", "threat", "quiet"] as const).map((t) => (
                <div key={t} className={`px-4 py-3 rounded-xl border ${TYPE_STYLE[t].cls}`}>
                  <div className="font-display text-2xl font-semibold">{report.cct[t]}</div>
                  <div className="text-xs uppercase tracking-wider">{TYPE_STYLE[t].label}s</div>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-3">
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-tight">Where your clock goes, by opening</h2>
              <p className="text-sm text-zinc-400">Your first 10 moves of each opening, across all your timed games.</p>
            </div>
            <div className="panel p-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-zinc-500 text-left"><tr><th className="font-normal">Opening</th><th className="font-normal">Games</th><th className="font-normal">First 10 moves</th><th className="font-normal">Clock left after move 15</th><th className="font-normal">Lost on time</th></tr></thead>
                <tbody>
                  {(() => {
                    const maxShare = Math.max(...report.openings.slice(0, 12).map((o) => o.openingShare), 1);
                    return report.openings.slice(0, 12).map((o) => (
                      <tr key={o.color + o.family} className="border-t border-white/5">
                        <td className="py-2">{o.family} <span className="text-zinc-500 text-xs">as {o.color === "w" ? "White" : "Black"}</span></td>
                        <td>{o.games}</td>
                        <td>
                          <div className="flex items-center gap-2">
                            <div className="h-2 w-24 rounded-full bg-zinc-800 overflow-hidden"><div className={`h-full rounded-full ${o.openingShare === maxShare ? "bg-red-400" : "bg-violet-400"}`} style={{ width: `${(o.openingShare / maxShare) * 100}%` }} /></div>
                            <span className="tabular-nums text-zinc-300">{o.openingSeconds}s · {o.openingShare}%</span>
                          </div>
                        </td>
                        <td className="tabular-nums text-zinc-300">{o.clockLeftAfter}%</td>
                        <td className={`tabular-nums ${o.timeLossRate >= 12 ? "text-red-300" : "text-zinc-300"}`}>{o.timeLossRate}% <span className="text-zinc-500 text-xs">({o.timeLosses})</span></td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </div>
          </section>

          <p className="text-xs text-zinc-500">
            {report.gamesScanned} recent games judged at depth {report.depth} · {new Date(report.createdAt).toLocaleString()} ·{" "}
            {!DEMO && <>
            <button onClick={() => scan(200)} disabled={!!progress} className="underline hover:text-zinc-300">rescan</button>{" · "}
            <button onClick={() => scan(500)} disabled={!!progress} className="underline hover:text-zinc-300">scan 500 games</button>
            </>}
          </p>
        </>
      )}
    </div>
  );
}

/** Rounds of 10 from one training source (due ones first): Spot it fast, or Pick a plan. */
function Round({ username, source, title, blurb }: { username: string; source: "clock" | "quiet"; title: string; blurb: string }) {
  const [items, setItems] = useState<TrainItem[] | null>(null);
  const [model, setModel] = useState<number | undefined>(undefined);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let alive = true;
    fetch(`/api/train?username=${encodeURIComponent(username)}&only=${source}&size=10`).then((r) => r.json()).then((d) => { if (alive) { setItems(d.items ?? []); setModel(d.level?.model); } });
    return () => { alive = false; };
  }, [username, round, source]);
  if (!items) return null;
  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-display text-2xl font-semibold tracking-tight">{title}</h2>
        <p className="text-sm text-zinc-400">{blurb}</p>
      </div>
      {items.length
        ? <TrainRunner key={round} username={username} items={items} model={model} onRestart={() => setRound((r) => r + 1)} restartLabel="Next round of 10" />
        : <p className="panel p-4 text-sm text-zinc-400">All caught up: every position is scheduled for later. Rescan with more games to add new ones.</p>}
    </section>
  );
}

/** Month by month: how often long thinks and normal-speed moves found a good move when there was something to find. */
function LongThinkTrend({ monthly }: { monthly: ClockReport["monthly"] }) {
  const months = monthly.filter((m) => m.long.n >= 8);
  if (months.length < 2) return null;
  const pctOf = (s: { n: number; good: number }) => (s.n ? Math.round((s.good / s.n) * 100) : 0);
  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-display text-2xl font-semibold tracking-tight">Your long thinks, month by month</h2>
        <p className="text-sm text-zinc-400">In positions with something to find (an attack on the king, or one clearly best move): how often you found a good move. The goal is the violet bar catching up with the blue one.</p>
      </div>
      <div className="panel p-5">
        <div className="flex items-end gap-4 h-44">
          {months.map((m) => (
            <div key={m.month} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
              <div className="flex items-end gap-1 w-full h-full justify-center">
                {([["long", m.long, "from-violet-600 to-fuchsia-400"], ["normal", m.normal, "from-sky-600 to-cyan-300"]] as const).map(([k, s, grad]) => (
                  <div key={k} className="flex flex-col items-center justify-end h-full w-1/2 max-w-8">
                    <span className="text-[10px] tabular-nums text-zinc-300">{pctOf(s)}%</span>
                    <div className={`w-full rounded-t-md bg-gradient-to-t ${grad}`} style={{ height: `${pctOf(s)}%` }} title={`${s.good} of ${s.n}`} />
                  </div>
                ))}
              </div>
              <span className="text-xs text-zinc-500">{new Date(m.month + "-01T00:00:00Z").toLocaleDateString(undefined, { month: "short", year: "2-digit", timeZone: "UTC" })}</span>
              <span className="text-[10px] text-zinc-600">{m.long.n} long</span>
            </div>
          ))}
        </div>
        <div className="flex gap-4 text-xs text-zinc-400 mt-3">
          <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-violet-500 mr-1" />Long thinks</span>
          <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-sky-500 mr-1" />Normal speed</span>
        </div>
      </div>
    </section>
  );
}

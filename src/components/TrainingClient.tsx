"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import ImprovementPlan from "./ImprovementPlan";
import { REFRESHED } from "./RefreshBanner";
import TrainRunner, { SOURCE_STYLE } from "./TrainRunner";
import type { Progress, TrainItem, TrainSource } from "@/lib/training";

interface Session {
  items: TrainItem[];
  weights: Record<TrainSource, number>;
  available: Record<TrainSource, number>;
  progress: Progress;
  level: { model: number; rating: number; lichess?: number; site?: "chesscom" | "lichess"; blindspots: number; total: number } | null;
}
const SOURCES: TrainSource[] = ["opening", "blindspot", "clock", "quiet"];
const SETUP: Record<TrainSource, { text: string; href: (u: string) => string }> = {
  blindspot: { text: "Review a few games to add your own mistakes", href: (u) => `/player/${u}` },
  opening: { text: "Scan your openings to add your opening habits", href: (u) => `/openings/${u}` },
  clock: { text: "Analyze your long thinks to add Spot it fast", href: (u) => `/clock/${u}` },
  quiet: { text: "Analyze your long thinks to add Pick a plan", href: (u) => `/clock/${u}` },
};

export default function TrainingClient({ username }: { username: string }) {
  const [session, setSession] = useState<Session | null>(null);
  const [round, setRound] = useState(0);
  const [planVersion, setPlanVersion] = useState(0);

  const load = useCallback(async (keepItems: boolean) => {
    const d: Session = await fetch(`/api/train?username=${encodeURIComponent(username)}`).then((r) => r.json());
    setSession((s) => (keepItems && s ? { ...d, items: s.items } : d));
  }, [username]);

  useEffect(() => {
    let alive = true;
    fetch(`/api/train?username=${encodeURIComponent(username)}`).then((r) => r.json()).then((d) => { if (alive) setSession(d); });
    return () => { alive = false; };
  }, [username]);

  useEffect(() => {
    const on = () => { load(true); setPlanVersion((v) => v + 1); };
    window.addEventListener(REFRESHED, on);
    return () => window.removeEventListener(REFRESHED, on);
  }, [load]);

  const totalWeight = session ? SOURCES.reduce((a, s) => a + session.weights[s], 0) : 0;
  const p = session?.progress;

  return (
    <div className="w-full max-w-[1400px] mx-auto px-4 py-6 space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 animate-[fadeUp_400ms_ease-out_both]">
        <div>
          <Link href={`/player/${username}`} className="text-sm text-zinc-400 hover:text-white">← {username}</Link>
          <h1 className="font-display text-4xl font-semibold tracking-tight mt-1">Today&apos;s training</h1>
          <p className="text-zinc-400 mt-1 max-w-2xl">
            A short session from your own games: positions you missed, opening habits that cost you, and strong moves you
            took too long to find. Weighted by what each costs you; misses come back tomorrow, solved ones later and later.
          </p>
        </div>
        {p && (
          <div className="flex gap-2 items-center">
            <Link href={`/drills/${username}`} className="px-4 py-2 rounded-lg text-sm font-semibold bg-rose-500/20 border border-rose-400/40 hover:bg-rose-500/30">🎯 Targeted drills</Link>
            <Stat value={p.streakDays ? `🔥 ${p.streakDays}` : "0"} label={p.streakDays === 1 ? "day streak" : "day streak"} />
            <Stat value={String(p.today)} label="trained today" />
          </div>
        )}
      </header>

      {!session && <p className="text-zinc-400">Building your session…</p>}

      {session && (
        <>
          {totalWeight > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-zinc-500">This session&apos;s mix:</span>
              {SOURCES.filter((s) => session.weights[s] > 0).map((s) => (
                <span key={s} className={`px-2.5 py-1 rounded-lg border text-xs ${SOURCE_STYLE[s].cls}`}>
                  {SOURCE_STYLE[s].label} · {session.items.filter((i) => i.source === s).length} positions · {Math.round((session.weights[s] / totalWeight) * 100)}% of what these cost you
                </span>
              ))}
            </div>
          )}

          {session.level && (
            <p className="text-sm text-zinc-400 -mt-2">
              Ranked <b className="text-zinc-200">learnable-first</b> with Maia, a model of how Lichess players around <b className="text-zinc-200">{session.level.model}</b> play
              ({session.level.site === "chesscom" && session.level.lichess
                ? <>your chess.com level is about {session.level.lichess} on Lichess&apos;s scale</>
                : <>your recent rating: {session.level.rating}</>}). <b className="text-rose-200">{session.level.blindspots}</b> of your {session.level.total} positions are moves most of your peers find: those are your blindspots, and they come first.
            </p>
          )}

          {session.items.length > 0 ? (
            <TrainRunner
              key={round}
              username={username}
              model={session.level?.model}
              items={session.items}
              onFinished={() => { load(true); setPlanVersion((v) => v + 1); }}
              onRestart={() => { setRound((r) => r + 1); load(false); }}
              restartLabel="Another round"
            />
          ) : (
            <section className="panel p-6 space-y-2 max-w-2xl">
              <h2 className="font-display text-2xl font-semibold">{SOURCES.some((s) => session.available[s]) ? "All caught up for today" : "Nothing to train yet"}</h2>
              <p className="text-sm text-zinc-400">
                {SOURCES.some((s) => session.available[s])
                  ? "Every position you've trained is scheduled for later. Come back tomorrow, or add more positions below."
                  : "Training is built from your analyzed games. Start with one of these:"}
              </p>
            </section>
          )}

          {SOURCES.some((s) => !session.available[s]) && (
            <div className="flex flex-wrap gap-2">
              {SOURCES.filter((s) => !session.available[s]).map((s) => (
                <Link key={s} href={SETUP[s].href(username)} className="px-3 py-2 rounded-lg text-sm bg-white/5 border border-white/10 hover:bg-white/10">+ {SETUP[s].text}</Link>
              ))}
            </div>
          )}

          {p && p.weeks.some((w) => w.n) && <ProgressCard progress={p} />}

          <div>
            <ImprovementPlan username={username} version={planVersion} />
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="panel px-4 py-2 text-center">
      <div className="font-display text-2xl font-semibold">{value}</div>
      <div className="text-[11px] uppercase tracking-wider text-zinc-500">{label}</div>
    </div>
  );
}

function ProgressCard({ progress }: { progress: Progress }) {
  const maxN = Math.max(...progress.weeks.map((w) => w.n), 1);
  return (
    <section className="panel p-5 space-y-4">
      <div>
        <h2 className="font-display text-2xl font-semibold tracking-tight">Are you improving?</h2>
        <p className="text-sm text-zinc-400">First-try solve rate per week (bar height: positions trained). Spaced repetition only counts the first try.</p>
      </div>
      <div className="flex items-end gap-3 h-40">
        {progress.weeks.map((w) => {
          const rate = w.n ? Math.round((w.solved / w.n) * 100) : null;
          return (
            <div key={w.week} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
              <span className="text-xs tabular-nums text-zinc-300">{rate !== null ? `${rate}%` : ""}</span>
              <div className="w-full rounded-t-md bg-white/5 relative overflow-hidden" style={{ height: `${Math.max(w.n ? 8 : 2, (w.n / maxN) * 100)}%` }}>
                {rate !== null && <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-emerald-500/70 to-emerald-300/70" style={{ height: `${rate}%` }} />}
              </div>
              <span className="text-[10px] text-zinc-500">{new Date(w.week + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" })}</span>
            </div>
          );
        })}
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {SOURCES.map((s) => {
          const b = progress.bySource[s];
          if (!b.n) return null;
          const delta = b.recentRate !== null && b.earlierRate !== null ? b.recentRate - b.earlierRate : null;
          return (
            <div key={s} className={`rounded-xl border px-4 py-3 ${SOURCE_STYLE[s].cls}`}>
              <div className="text-xs uppercase tracking-wider">{SOURCE_STYLE[s].label}</div>
              <div className="font-display text-xl font-semibold">{Math.round((b.solved / b.n) * 100)}% <span className="text-sm font-normal opacity-70">of {b.n}</span></div>
              <div className="text-xs opacity-80">
                {delta !== null ? `Last 2 weeks ${b.recentRate}% vs ${b.earlierRate}% before (${delta >= 0 ? "+" : ""}${delta})` : b.recentRate !== null ? `Last 2 weeks: ${b.recentRate}%` : "Keep going to see a trend"}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

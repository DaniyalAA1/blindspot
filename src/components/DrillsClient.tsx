"use client";
// Drills: targeted practice on the player's highest-ROI weaknesses. Decks come from their own games
// (an opening, a tactic motif, a positional idea, an endgame type, the clock); every answer is judged
// by Stockfish and feeds the same spaced repetition as the rest of training.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import MiniBoard from "./MiniBoard";
import { REFRESHED } from "./RefreshBanner";
import TrainRunner from "./TrainRunner";
import type { DrillSession, DrillsOverview } from "@/lib/drillData";
import { localDay, weekDayStart, type DrillCategory } from "@/lib/drills";

type Deck = DrillsOverview["decks"][number];
const TREND: Record<"better" | "worse" | "same", { text: string; cls: string }> = {
  better: { text: "↘ Fading", cls: "text-emerald-300 bg-emerald-500/10 border-emerald-400/30" },
  worse: { text: "↗ Happening more", cls: "text-rose-200 bg-rose-500/15 border-rose-400/30" },
  same: { text: "→ Still happening", cls: "text-amber-200 bg-amber-500/10 border-amber-400/30" },
};

const SIZES = [5, 10, 20];
const TIMERS: { secs: number | null; label: string }[] = [{ secs: null, label: "Untimed" }, { secs: 30, label: "30s" }, { secs: 15, label: "15s" }];
const CAT_TONE: Record<DrillCategory, string> = {
  openings: "from-violet-500/25 to-violet-500/5 border-violet-400/30",
  tactics: "from-rose-500/25 to-rose-500/5 border-rose-400/30",
  defense: "from-orange-500/25 to-orange-500/5 border-orange-400/30",
  positional: "from-sky-500/25 to-sky-500/5 border-sky-400/30",
  endgame: "from-emerald-500/25 to-emerald-500/5 border-emerald-400/30",
  clock: "from-amber-500/25 to-amber-500/5 border-amber-400/30",
};
const CAT_BAR: Record<DrillCategory, string> = {
  openings: "bg-violet-400", tactics: "bg-rose-400", defense: "bg-orange-400", positional: "bg-sky-400", endgame: "bg-emerald-400", clock: "bg-amber-400",
};

function ago(s: number) {
  if (!s) return "";
  const days = Math.floor((Date.now() / 1000 - s) / 86_400);
  if (days < 1) return "today";
  if (days < 2) return "yesterday";
  if (days < 45) return `${days} days ago`;
  if (days < 548) return `${Math.round(days / 30)} months ago`;
  return `${Math.round(days / 365)} years ago`;
}

/** Points lost per 100 games lately: what fixing this deck is worth now. */
const per100 = (d: Deck, recentGames: number) => (recentGames >= 10 ? Math.round((d.stats.recentPoints / recentGames) * 1000) / 10 : null);

export default function DrillsClient({ username }: { username: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const which = params.get("deck");
  const [data, setData] = useState<DrillsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<DrillSession | null>(null);
  const [missing, setMissing] = useState(false);
  const [size, setSize] = useState(10);
  const [timer, setTimer] = useState<number | null>(null);
  const [round, setRound] = useState(0);
  const [openCats, setOpenCats] = useState<Set<DrillCategory>>(new Set());
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    fetch(`/api/drills?username=${encodeURIComponent(username)}`)
      .then((r) => (r.ok ? r.json() : r.json().then((e) => Promise.reject(new Error(e.error)))))
      .then((d) => { if (alive) setData(d); })
      .catch((e) => { if (alive) setError(String(e.message ?? e)); });
    return () => { alive = false; };
  }, [username, version]);

  useEffect(() => {
    if (!which) return;
    let alive = true;
    fetch(`/api/drills?username=${encodeURIComponent(username)}&deck=${encodeURIComponent(which)}&size=${size}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive) { setSession(d); setMissing(!d); } });
    return () => { alive = false; setSession(null); setMissing(false); };
  }, [username, which, size, round]);

  useEffect(() => {
    const on = () => setVersion((v) => v + 1);
    window.addEventListener(REFRESHED, on);
    return () => window.removeEventListener(REFRESHED, on);
  }, []);

  const go = useCallback((deck: string | null) => {
    const u = `/drills/${encodeURIComponent(username)}${deck ? `?deck=${encodeURIComponent(deck)}` : ""}`;
    router.push(u, { scroll: false });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [router, username]);

  const maxScore = data?.decks[0]?.score ?? 1;
  const top = data?.top ? data.top.map((id) => data.decks.find((d) => d.id === id)!).filter(Boolean) : [];

  return (
    <div className="w-full max-w-[1400px] mx-auto px-4 py-6 space-y-6">
      {!which && <header className="flex flex-wrap items-end justify-between gap-4 animate-[fadeUp_400ms_ease-out_both]">
        <div>
          <Link href={`/player/${username}`} className="text-sm text-zinc-400 hover:text-white">← {username}</Link>
          <h1 className="font-display text-4xl font-semibold tracking-tight mt-1">Drills</h1>
          <p className="text-zinc-400 mt-1 max-w-2xl">
            Targeted practice on what costs you the most: the openings you play, the tactics you miss, the positional ideas
            you get wrong. Every position is from your own games, every answer is judged by Stockfish.
          </p>
        </div>
        {data && (
          <div className="flex gap-2">
            <Stat value={data.totals.positions.toLocaleString()} label="positions" />
            <Stat value={data.decks.length.toString()} label="decks" />
            <Stat value={data.totals.mastered.toLocaleString()} label="mastered" />
          </div>
        )}
      </header>}

      {error && <p className="text-red-300">{error}</p>}
      {!data && !error && !which && <p className="text-zinc-400">Sorting your positions into decks…</p>}

      {which && (
        <section className="panel p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <button onClick={() => go(null)} className="text-sm text-zinc-400 hover:text-white">← All drills</button>
              <h1 className="font-display text-3xl font-semibold tracking-tight">{session?.title ?? (missing ? "No positions for this drill yet" : "Building your drill…")}</h1>
            </div>
            <div className="flex flex-col items-end gap-1.5 text-sm">
            <div className="flex items-center gap-1" title="Timed: find the move before the clock runs out, like in a game">
              <span className="text-zinc-500 mr-1">Clock</span>
              {TIMERS.map((t) => (
                <button key={t.label} onClick={() => { setTimer(t.secs); setRound((r) => r + 1); }}
                  className={`px-2.5 py-1 rounded-md border ${timer === t.secs ? "bg-amber-500/25 border-amber-400/50" : "bg-white/5 border-white/10 hover:bg-white/10"}`}>{t.label}</button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <span className="text-zinc-500 mr-1">Positions</span>
              {SIZES.map((n) => (
                <button key={n} onClick={() => { setSize(n); setRound((r) => r + 1); }}
                  className={`px-2.5 py-1 rounded-md border ${size === n ? "bg-violet-500/30 border-violet-400/50" : "bg-white/5 border-white/10 hover:bg-white/10"}`}>{n}</button>
              ))}
            </div>
            </div>
          </div>
          {missing && <p className="text-zinc-300">This drill needs at least 3 positions from your reviewed games. Review more games (or let the whole-history review finish), then try again, or pick a deck below.</p>}
          <DeckHints session={session} decks={data?.decks ?? []} />
          {session && session.items.length > 0 && (
            <TrainRunner
              key={`${which}-${round}`}
              username={username}
              model={session.level?.model}
              items={timer ? session.items.map((it) => ({ ...it, timeLimit: timer, timeNote: "your drill clock" })) : session.items}
              onFinished={() => setVersion((v) => v + 1)}
              onRestart={() => setRound((r) => r + 1)}
              restartLabel="Another round"
            />
          )}
          {session && !session.items.length && (
            <p className="text-zinc-300">Nothing is due in this deck right now: every position is scheduled for later. Pick another deck, or come back tomorrow.</p>
          )}
        </section>
      )}

      {data && !which && top.length > 0 && (
        <section className={`rounded-2xl border bg-gradient-to-br p-5 md:p-6 ${CAT_TONE[top[0].category]} grid md:grid-cols-[1fr_auto] gap-5 items-center`}>
          <div className="space-y-3">
            <div className="text-xs uppercase tracking-wider text-zinc-300">Highest return right now</div>
            <h2 className="font-display text-3xl font-semibold tracking-tight">Drill your top 3 weaknesses</h2>
            <ol className="space-y-1.5">
              {top.map((d, i) => {
                const p = per100(d, data.recentGames);
                return (
                  <li key={d.id} className="flex flex-wrap items-baseline gap-x-2 text-sm">
                    <span className="text-zinc-500 tabular-nums">{i + 1}.</span>
                    <button onClick={() => go(d.id)} className="font-semibold hover:underline">{d.icon} {d.title}</button>
                    <span className="text-zinc-400">{CATEGORY_LABEL[d.category]}</span>
                    <span className="text-zinc-400">· {p !== null ? `${p} pts per 100 games lately` : `${d.stats.points} pts lost`}</span>
                  </li>
                );
              })}
            </ol>
            <AreaBar categories={data.categories} />
            <p className="text-xs text-zinc-400 max-w-xl">
              Ranked by points lost in your {data.reviewedGames.toLocaleString()} reviewed games (win chance given up ÷ 100), recent games
              counting more, and less once you&apos;ve mastered a deck.
            </p>
          </div>
          <div className="flex md:flex-col gap-2">
            <button onClick={() => go("top")} className="btn-primary px-6 py-3 text-base">▶ Start drill</button>
            <Link href={`/train/${username}`} className="text-center px-4 py-2 rounded-lg text-sm bg-white/5 border border-white/10 hover:bg-white/10">Today&apos;s training</Link>
          </div>
        </section>
      )}

      {data && !which && data.week && <WeekPlanCard week={data.week} decks={data.decks} onGo={go} />}

      {data && !data.decks.length && (
        <section className="panel p-6 space-y-2 max-w-2xl">
          <h2 className="font-display text-2xl font-semibold">No drills yet</h2>
          <p className="text-sm text-zinc-400">Drills are built from your reviewed games. Review some games (or run the whole-history review on your player page), then come back.</p>
          <Link href={`/player/${username}`} className="btn-primary inline-block px-4 py-2 text-sm">Go to your games</Link>
        </section>
      )}

      {data && (!which || missing) && data.categories.filter((c) => c.decks).map((c) => {
        const decks = data.decks.filter((d) => d.category === c.key);
        const open = openCats.has(c.key);
        const shown = open ? decks : decks.slice(0, 4);
        return (
          <section key={c.key} id={`cat-${c.key}`} className="space-y-3 scroll-mt-20">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-semibold tracking-tight">{c.icon} {c.title}</h2>
                <p className="text-sm text-zinc-400">{c.blurb}</p>
              </div>
              {decks.length > 1 && (
                <button onClick={() => go(`cat:${c.key}`)} className="px-3 py-1.5 rounded-lg text-sm bg-white/5 border border-white/10 hover:bg-white/10">▶ Mix the top {Math.min(3, decks.length)}</button>
              )}
            </div>
            <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {shown.map((d) => <DeckCard key={d.id} deck={d} maxScore={maxScore} recentGames={data.recentGames} onDrill={() => go(d.id)} />)}
            </div>
            {decks.length > 4 && (
              <button onClick={() => setOpenCats((s) => { const n = new Set(s); if (open) n.delete(c.key); else n.add(c.key); return n; })}
                className="text-sm text-violet-300 hover:text-violet-200">{open ? "Show fewer" : `Show all ${decks.length}`}</button>
            )}
          </section>
        );
      })}
    </div>
  );
}

const CATEGORY_LABEL: Record<DrillCategory, string> = {
  openings: "opening", tactics: "tactics", defense: "defence", positional: "positional", endgame: "endgame", clock: "clock",
};

function DeckHints({ session, decks }: { session: DrillSession | null; decks: Deck[] }) {
  const mine = useMemo(() => (session ? session.decks.map((s) => decks.find((d) => d.id === s.id)).filter((d) => d !== undefined) : []), [session, decks]);
  if (!mine.length) return null;
  return (
    <ul className="space-y-0.5 text-sm">
      {mine.map((d) => (
        <li key={d.id} className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-semibold">{d.icon} {d.title}</span>
          {session && session.decks.length > 1 && <span className="text-xs text-zinc-500 tabular-nums">{session.items.filter((i) => i.deck === d.id).length} positions</span>}
          <span className="text-zinc-400">{d.hint}</span>
          {d.href && <Link href={d.href} className="text-xs text-violet-300 hover:text-violet-200">Learn the idea →</Link>}
        </li>
      ))}
    </ul>
  );
}

function DeckCard({ deck: d, maxScore, recentGames, onDrill }: { deck: Deck; maxScore: number; recentGames: number; onDrill: () => void }) {
  const s = d.stats;
  const p = per100(d, recentGames);
  const mastery = s.tried ? Math.round((s.solved / s.tried) * 100) : null;
  return (
    <div className={`group rounded-xl border bg-gradient-to-b p-3 flex flex-col gap-2.5 ${CAT_TONE[d.category]}`}>
      <div className="flex gap-3">
        {d.preview && (
          <button onClick={onDrill} className="w-24 shrink-0" aria-label={`Drill ${d.title}`}>
            <MiniBoard fen={d.preview.fen} orientation={d.preview.color === "b" ? "black" : "white"} className="rounded-md group-hover:opacity-90" />
          </button>
        )}
        <div className="min-w-0 space-y-1">
          <h3 className="font-semibold leading-tight">{d.icon} {d.title}</h3>
          {d.dormant && <span className="inline-block text-[11px] px-1.5 py-0.5 rounded border text-zinc-300 bg-white/5 border-white/15" title="None of these in your last 90 days of games: ranked lower">Not lately</span>}
          {d.trend && !d.dormant && (
            <span className={`inline-block text-[11px] px-1.5 py-0.5 rounded border ${TREND[d.trend.status].cls}`}
              title={`Per reviewed game: ${d.trend.recentRate} in the last 90 days vs ${d.trend.earlierRate} in the year before`}>{TREND[d.trend.status].text}</span>
          )}
          {d.opening
            ? <p className="text-xs text-zinc-300">{d.opening.games.toLocaleString()} games · {d.opening.score}% score</p>
            : <p className="text-xs text-zinc-400 line-clamp-3">{d.blurb}</p>}
        </div>
      </div>
      <div className="space-y-1" title="Return on investment: points lost in your games, recent ones counting more, less once mastered">
        <div className="flex justify-between text-xs">
          <span className="text-zinc-400">ROI</span>
          <span className="tabular-nums text-zinc-200">{p !== null ? `${p} pts / 100 games lately` : `${s.points} pts lost`}</span>
        </div>
        <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
          <div className={`h-full rounded-full ${CAT_BAR[d.category]}`} style={{ width: `${Math.max(4, (d.score / maxScore) * 100)}%` }} />
        </div>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-zinc-400">
        <span>{s.positions.toLocaleString()} positions{s.due < s.positions ? ` · ${s.due.toLocaleString()} ready` : ""}</span>
        <span>{s.recent} in last 90 days</span>
        {s.lastSeen > 0 && <span>last {ago(s.lastSeen)}</span>}
        {d.practice.n > 0
          ? <span className="text-emerald-300">Drilled {d.practice.n} this month · {Math.round((d.practice.solved / d.practice.n) * 100)}% first try</span>
          : mastery !== null && <span className="text-emerald-300">{mastery}% solved · {s.mastered} mastered</span>}
      </div>
      <div className="mt-auto flex items-center gap-2">
        <button onClick={onDrill} disabled={!s.due} className="btn-primary px-3 py-1.5 text-sm disabled:opacity-40">{s.due ? "▶ Drill" : "All caught up"}</button>
        {d.category === "openings" && d.href
          ? <Link href={withParam(d.href, "drill", "line")} className="px-2.5 py-1.5 rounded-lg text-xs bg-white/5 border border-white/10 hover:bg-white/10" title="Play your opening as a line: your real opponents' replies, Stockfish judging every move">♟ Play the line</Link>
          : d.href && <Link href={d.href} className="text-xs text-zinc-400 hover:text-white">Learn →</Link>}
      </div>
    </div>
  );
}

function withParam(href: string, key: string, value: string) {
  const [path, query = ""] = href.split("?");
  const q = new URLSearchParams(query);
  q.set(key, value);
  return `${path}?${q}`;
}

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** This week's plan: three focus decks, rotating Mon-Sat, all three mixed on Sunday. */
function WeekPlanCard({ week, decks, onGo }: { week: NonNullable<DrillsOverview["week"]>; decks: Deck[]; onGo: (deck: string) => void }) {
  const byId = new Map(decks.map((d) => [d.id, d]));
  const todayIso = localDay();
  const todayDeck = week.today === "mix" ? null : byId.get(week.today);
  const doneToday = week.days.find((d) => d.date === todayIso)?.n ?? 0;
  const total = week.decks.reduce((a, d) => a + Math.min(d.done, d.target), 0);
  const target = week.decks.reduce((a, d) => a + d.target, 0);
  return (
    <section className="panel p-5 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-xs uppercase tracking-wider text-zinc-400">Week of {new Date(weekDayStart(week.week)).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</div>
          <h2 className="font-display text-2xl font-semibold tracking-tight">This week&apos;s plan</h2>
          <p className="text-sm text-zinc-400 max-w-xl">Three focus areas, {week.perDay} positions a day. Each one gets two days; Sunday mixes all three. Next week the plan rotates to your next-biggest weaknesses.</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <button onClick={() => onGo("today")} className="btn-primary px-5 py-2.5">
            ▶ {doneToday >= week.perDay ? "Another round" : "Today's drill"}: {todayDeck ? `${todayDeck.icon} ${todayDeck.title}` : "all three"}
          </button>
          <span className="text-xs text-zinc-400 tabular-nums">{doneToday >= week.perDay ? `✓ Done today (${doneToday})` : `${doneToday} of ${week.perDay} today`} · {total}/{target} this week</span>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {week.days.map((day, i) => {
          const d = day.deck === "mix" ? null : byId.get(day.deck);
          const isToday = day.date === todayIso;
          const past = day.date < todayIso;
          const done = day.n >= week.perDay;
          return (
            <button key={day.date} onClick={() => onGo(day.deck === "mix" ? "week" : day.deck)} title={`${DAY_NAMES[i]}: ${d ? d.title : "all three"}${day.n ? ` · ${day.n} done` : ""}`}
              className={`rounded-lg border px-1 py-2 text-center transition-colors ${isToday ? "border-violet-400/70 bg-violet-500/20" : "border-white/10 bg-white/[0.03] hover:bg-white/[0.07]"} ${past && !done ? "opacity-60" : ""}`}>
              <div className="text-[11px] uppercase tracking-wider text-zinc-400">{DAY_NAMES[i]}</div>
              <div className="text-xl leading-tight my-0.5">{d ? d.icon : "🔀"}</div>
              <div className={`text-[11px] tabular-nums ${done ? "text-emerald-300" : "text-zinc-500"}`}>{done ? "✓" : day.n ? `${day.n}/${week.perDay}` : "·"}</div>
            </button>
          );
        })}
      </div>
      <div className="grid sm:grid-cols-3 gap-3">
        {week.decks.map((w) => {
          const d = byId.get(w.id);
          if (!d) return null;
          const pct = Math.min(100, (w.done / w.target) * 100);
          return (
            <button key={w.id} onClick={() => onGo(w.id)} className="text-left rounded-lg border border-white/10 bg-white/[0.03] hover:bg-white/[0.06] p-3 space-y-1.5">
              <div className="flex justify-between gap-2 text-sm">
                <span className="font-semibold truncate">{d.icon} {d.title}</span>
                <span className="text-zinc-400 tabular-nums shrink-0">{w.done}/{w.target}</span>
              </div>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden"><div className={`h-full rounded-full ${CAT_BAR[d.category]}`} style={{ width: `${Math.max(2, pct)}%` }} /></div>
              <div className="text-xs text-zinc-400">{w.done ? `${Math.round((w.solved / w.done) * 100)}% first try this week` : CATEGORY_LABEL[d.category]}</div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Where the return is, by area: each category's share of the total deck score. */
function AreaBar({ categories }: { categories: DrillsOverview["categories"] }) {
  const live = categories.filter((c) => c.score > 0);
  const total = live.reduce((a, c) => a + c.score, 0);
  if (!total) return null;
  return (
    <div className="space-y-1.5 max-w-xl pt-1">
      <div className="text-xs text-zinc-400">Where the return is, by area</div>
      <div className="flex h-2.5 rounded-full overflow-hidden gap-px bg-white/5" role="img"
        aria-label={live.map((c) => `${c.title} ${Math.round((c.score / total) * 100)}%`).join(", ")}>
        {live.map((c) => <div key={c.key} className={CAT_BAR[c.key]} style={{ width: `${(c.score / total) * 100}%` }} title={`${c.title}: ${Math.round((c.score / total) * 100)}%`} />)}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-zinc-300">
        {live.map((c) => (
          <a key={c.key} href={`#cat-${c.key}`} className="inline-flex items-center gap-1 hover:text-white">
            <span className={`w-2 h-2 rounded-full ${CAT_BAR[c.key]}`} />{c.title} {Math.round((c.score / total) * 100)}%
          </a>
        ))}
      </div>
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

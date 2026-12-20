"use client";
import { DEMO } from "@/lib/demo";
import Link from "next/link";
import { accountOf, siteOf, SITE_NAME } from "@/lib/players";
import { useEffect, useState } from "react";
import BlindspotTrainer from "./BlindspotTrainer";
import HistoryReview from "./HistoryReview";
import ImprovementPlan from "./ImprovementPlan";
import TopDrills from "./TopDrills";
import { REFRESHED, REFRESH_STARTED } from "./RefreshBanner";
import type { PlayerProfile } from "@/lib/types";
import { TAG_LABEL, readNdjson } from "@/lib/ui";

interface GameRow {
  id: string;
  url: string;
  endTime: number;
  timeClass: string;
  timeControl: string;
  white: { username: string; rating: number; result: string };
  black: { username: string; rating: number; result: string };
  userColor: "w" | "b" | null;
  userResult: "win" | "loss" | "draw" | null;
  opening: string;
  moves: number;
  analyzed: boolean;
}

const RESULT_STYLE = {
  win: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
  loss: "bg-red-500/15 text-red-300 ring-red-500/30",
  draw: "bg-zinc-500/15 text-zinc-300 ring-zinc-500/30",
} as const;

export default function PlayerClient({ username }: { username: string }) {
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [games, setGames] = useState<GameRow[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [opening, setOpening] = useState<string>("");
  const [timeClass, setTimeClass] = useState<string>("");
  const [batch, setBatch] = useState<{ done: number; total: number } | null>(null);

  const [version, setVersion] = useState(0);
  const [loadedVersion, setLoadedVersion] = useState(-1);
  const load = () => setVersion((v) => v + 1);
  // The background refresh after an import changes reviews and the plan: reload when it ends.
  useEffect(() => {
    const on = () => setVersion((v) => v + 1);
    window.addEventListener(REFRESHED, on);
    return () => window.removeEventListener(REFRESHED, on);
  }, []);

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetch(`/api/games?username=${username}`).then((r) => r.json()),
      fetch(`/api/profile?username=${username}`).then((r) => r.json()),
    ]).then(([g, p]) => {
      if (!alive) return;
      setGames(Array.isArray(g) ? g : []);
      if (!p.error) setProfile(p);
      setLoadedVersion(version);
    });
    return () => { alive = false; };
  }, [username, version]);

  const refresh = async () => {
    setStatus(`Contacting ${SITE_NAME[siteOf(username)]}…`);
    const res = await fetch("/api/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username }) });
    if (!res.ok) return setStatus((await res.json()).error);
    await readNdjson(res, (m) => {
      if (m.type === "progress") setStatus(m.message as string);
      if (m.type === "done") {
        setStatus(`Up to date: ${m.total} games (${m.added} new).${m.refreshing ? " Updating your training in the background." : ""}`);
        if (m.refreshing) window.dispatchEvent(new Event(REFRESH_STARTED));
      }
      if (m.type === "error") setStatus(`Error: ${m.message}`);
    });
    load();
  };

  // Engine-review a batch of recent games so the pattern profile has data to learn from.
  const analyzeRecent = async (count: number) => {
    const todo = games.filter((g) => !g.analyzed && g.userColor).slice(0, count);
    setBatch({ done: 0, total: todo.length });
    for (const [i, g] of todo.entries()) {
      const res = await fetch("/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, id: g.id }) });
      await readNdjson(res, () => {});
      setBatch({ done: i + 1, total: todo.length });
    }
    setBatch(null);
    load();
  };

  const openings = profile?.openings ?? [];
  const shown = games.filter((g) => (!DEMO || g.analyzed) && (!opening || g.opening === opening || g.opening.startsWith(opening + " ")) && (!timeClass || g.timeClass === timeClass));
  const tags = Object.entries(profile?.mistakeTags ?? {}).sort((a, b) => b[1] - a[1]);
  const maxTag = tags[0]?.[1] ?? 1;

  return (
    <div className="w-full max-w-6xl mx-auto px-4 py-8 space-y-6">
      <header className="flex flex-wrap items-center gap-4 animate-[fadeUp_400ms_ease-out_both]">
        <span className="grid place-items-center w-14 h-14 rounded-2xl bg-gradient-to-br from-violet-500 to-sky-500 font-display text-2xl font-semibold uppercase shadow-lg shadow-violet-900/40">{accountOf(username)[0]}</span>
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">
            {accountOf(username)}
            <span className="ml-2 align-middle text-xs font-sans font-semibold px-2 py-0.5 rounded-full bg-white/10 text-zinc-300">{SITE_NAME[siteOf(username)]}</span>
          </h1>
          <p className="text-sm text-zinc-400">
            {games.length ? `${games.length} games` : "No games yet"}
            {profile ? ` · ${profile.reviewedGames} reviewed` : ""}
          </p>
        </div>
        <div className="w-full lg:w-auto lg:ml-auto flex flex-wrap gap-2">
          <Link href={`/train/${username}`} className="btn-primary px-4 py-2 text-sm">▶ Today&apos;s training</Link>
          <Link href={`/drills/${username}`} className="px-4 py-2 rounded-lg text-sm font-semibold bg-rose-500/20 border border-rose-400/40 hover:bg-rose-500/30 transition-colors">🎯 Drills</Link>
          <Link href={`/lessons/${username}`} className="px-4 py-2 rounded-lg text-sm font-semibold bg-[#81b64c] hover:bg-[#a3d160] text-white shadow-[0_3px_0_0_#45753c] transition-colors">🎓 Lessons</Link>
          {/* The demo games span about a month: too short for trends. */}
          {!DEMO && <Link href={`/progress/${username}`} className="px-4 py-2 rounded-lg text-sm font-semibold bg-white/5 border border-white/10 hover:bg-white/10 hover:border-violet-400/40 transition-colors">📈 Progress</Link>}
          <Link href={`/clock/${username}`} className="px-4 py-2 rounded-lg text-sm font-semibold bg-white/5 border border-white/10 hover:bg-white/10 hover:border-violet-400/40 transition-colors">⏱ Clock lab</Link>
          <Link href={`/openings/${username}`} className="px-4 py-2 rounded-lg text-sm font-semibold bg-white/5 border border-white/10 hover:bg-white/10 hover:border-violet-400/40 transition-colors">♘ Opening lab</Link>
          {!DEMO && username !== "sample_player" && (
            <button onClick={refresh} className="btn-primary px-4 py-2 text-sm">↻ Sync from {SITE_NAME[siteOf(username)]}</button>
          )}
        </div>
      </header>
      {status && <p className="text-sm text-zinc-400">{status}</p>}

      {profile && profile.reviewedGames > 0 && <TopDrills username={username} version={version} />}
      {profile && profile.games > 0 && <ImprovementPlan username={username} version={version} />}

      {profile && profile.reviewedGames > 0 && <div id="trainer"><BlindspotTrainer username={username} version={version} /></div>}

      {profile && profile.games > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card title="Record">
            <div className="grid grid-cols-3 gap-2 text-center">
              {([["Wins", profile.results.win, "text-emerald-300"], ["Draws", profile.results.draw, "text-zinc-300"], ["Losses", profile.results.loss, "text-red-300"]] as const).map(([l, v, c]) => (
                <div key={l} className="rounded-lg bg-white/[0.03] border border-white/5 py-2">
                  <div className={`font-display text-2xl font-semibold ${c}`}>{v}</div>
                  <div className="text-[11px] uppercase tracking-wider text-zinc-500">{l}</div>
                </div>
              ))}
            </div>
            <ul className="text-sm text-zinc-400 mt-3 space-y-1">
              {Object.entries(profile.byTimeClass).map(([k, v]) => (
                <li key={k}>{k}: {v.games} games · {Math.round((v.wins / v.games) * 100)}% wins · avg {Math.round(v.avgRating)}</li>
              ))}
            </ul>
          </Card>
          <Card title="How your games end">
            <ul className="text-sm text-zinc-300 space-y-0.5">
              {Object.entries(profile.howGamesEnd).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => <li key={k}>{k}: <b>{v}</b></li>)}
            </ul>
          </Card>
          <Card title="Time usage" id="time">
            <ul className="text-sm text-zinc-300 space-y-0.5">
              {Object.entries(profile.time.avgSecondsPerMove).map(([k, v]) => <li key={k}>{k}: {v}s per move</li>)}
              <li>Fell below 10% of your clock in <b>{Math.round(profile.time.timeTroubleRate * 100)}%</b> of games</li>
              <li>Losses on time: <b>{profile.time.lossesOnTime}</b></li>
            </ul>
          </Card>
          <Card title={`Mistake patterns (${profile.reviewedGames} reviewed games)`} className="md:col-span-3">
            {tags.length === 0 && <p className="text-sm text-zinc-400">Review some games and Blindspot starts spotting your recurring patterns.</p>}
            <ul className="grid md:grid-cols-2 gap-x-10 gap-y-1.5">
              {tags.slice(0, 10).map(([t, c]) => (
                <li key={t} className="text-sm">
                  <div className="flex justify-between"><span>{TAG_LABEL[t] ?? t}</span><span className="text-zinc-400">{c}</span></div>
                  <div className="h-1.5 bg-zinc-800 rounded-full mt-1"><div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-400" style={{ width: `${(c / maxTag) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
            {!DEMO && games.some((g) => !g.analyzed && g.userColor) && (
              <button disabled={!!batch} onClick={() => analyzeRecent(10)} className="mt-4 text-xs px-3 py-1.5 rounded-lg bg-violet-500/15 text-violet-200 border border-violet-400/30 hover:bg-violet-500/25 disabled:opacity-50 transition-colors">
                {batch ? `Analyzing ${batch.done}/${batch.total}…` : "Analyze my 10 most recent unreviewed games"}
              </button>
            )}
            {!DEMO && username !== "sample_player" && <HistoryReview username={username} onFinished={load} />}
          </Card>
          <Card title="Openings" className="md:col-span-3">
            <div className="overflow-x-auto -mx-1 px-1">
            <table className="w-full text-sm">
              <thead className="text-zinc-500 text-left"><tr><th className="font-normal">Opening</th><th className="font-normal">As</th><th className="font-normal">Games</th><th className="font-normal">Score</th><th /></tr></thead>
              <tbody>
                {openings.slice(0, 12).map((o) => (
                  <tr key={o.color + o.name} className="border-t border-white/5 hover:bg-white/[0.02]">
                    <td className="py-2" title={Object.entries(o.variations ?? {}).sort((a, b) => b[1] - a[1]).map(([v, c]) => `${v} (${c})`).join("\n")}>
                      {o.name} <span className="text-zinc-500 text-xs">{Object.keys(o.variations ?? {}).length} lines</span>
                    </td>
                    <td>{o.color === "w" ? "White" : "Black"}</td>
                    <td>{o.games}</td>
                    <td className="py-1">
                      <div className="flex items-center gap-2">
                        <div className="flex h-2 w-28 rounded-full overflow-hidden bg-zinc-800" title={`${o.wins} wins, ${o.draws} draws, ${o.losses} losses`}>
                          <div className="bg-emerald-500" style={{ width: `${(o.wins / o.games) * 100}%` }} />
                          <div className="bg-zinc-500" style={{ width: `${(o.draws / o.games) * 100}%` }} />
                          <div className="bg-red-500" style={{ width: `${(o.losses / o.games) * 100}%` }} />
                        </div>
                        <span className="text-zinc-400 tabular-nums">{Math.round(((o.wins + o.draws / 2) / o.games) * 100)}%</span>
                      </div>
                    </td>
                    <td className="text-right whitespace-nowrap">
                      <Link href={`/openings/${username}?color=${o.color}&opening=${encodeURIComponent(o.name)}`} className="text-xs text-violet-300 hover:text-violet-200 mr-3">study →</Link>
                      <button className="text-xs text-zinc-400 hover:text-zinc-200" onClick={() => setOpening(o.name)}>games</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </Card>
        </div>
      )}

      <section>
        <div className="flex flex-wrap gap-2 items-center mb-2">
          <h2 className="font-display text-xl font-semibold mr-2">Games ({shown.length}){shown.length > 200 && <span className="ml-2 text-xs font-normal text-zinc-500">showing the 200 most recent</span>}</h2>
          <select value={timeClass} onChange={(e) => setTimeClass(e.target.value)} className="bg-zinc-900/80 border border-white/10 rounded-lg px-2.5 py-1.5 text-sm outline-none focus:border-violet-500">
            <option value="">All time controls</option>
            {[...new Set(games.map((g) => g.timeClass))].map((t) => <option key={t}>{t}</option>)}
          </select>
          {opening && <button onClick={() => setOpening("")} className="text-sm px-2.5 py-1 rounded-full bg-violet-500/20 text-violet-100 border border-violet-400/30 hover:bg-violet-500/30">{opening} ✕</button>}
        </div>
        {loadedVersion < 0 && <p className="text-sm text-zinc-400">Loading your games…</p>}
        {loadedVersion >= 0 && games.length === 0 && <p className="text-sm text-zinc-400">No games stored yet. Sync from {SITE_NAME[siteOf(username)]} to begin.</p>}
        <div className="panel divide-y divide-white/5 overflow-hidden">
          {shown.slice(0, 200).map((g) => {
            const opp = g.userColor === "w" ? g.black : g.white;
            return (
              <Link key={g.id} href={`/review/${username}/${g.id}`} className="group flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 hover:bg-white/[0.04] text-sm transition-colors">
                <span className={`w-12 text-center text-xs font-semibold uppercase tracking-wide rounded-full py-0.5 ring-1 ${g.userResult ? RESULT_STYLE[g.userResult] : "text-zinc-500 ring-zinc-700"}`}>{g.userResult ?? "—"}</span>
                <span className={`w-5 h-5 rounded grid place-items-center text-sm ${g.userColor === "w" ? "bg-zinc-100 text-zinc-900" : "bg-zinc-950 text-zinc-100 ring-1 ring-white/15"}`}>♚</span>
                <span className="w-44 truncate">vs {opp.username} ({opp.rating})</span>
                <span className="flex-1 truncate text-zinc-400">{g.opening}</span>
                <span className="text-zinc-500">{g.timeControl} · {g.moves} moves</span>
                <span className="text-zinc-500 w-24 text-right">{new Date(g.endTime * 1000).toLocaleDateString()}</span>
                <span className={`text-xs w-20 text-right ${g.analyzed ? "text-sky-300" : "text-zinc-500 group-hover:text-violet-300"} transition-colors`}>{g.analyzed ? "✓ reviewed" : "review →"}</span>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function Card({ title, children, className = "", id }: { title: string; children: React.ReactNode; className?: string; id?: string }) {
  return (
    <div id={id} className={`panel p-5 scroll-mt-20 ${className}`}>
      <h3 className="text-xs uppercase tracking-[0.14em] text-zinc-400 mb-3">{title}</h3>
      {children}
    </div>
  );
}

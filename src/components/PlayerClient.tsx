"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import BlindspotTrainer from "./BlindspotTrainer";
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

const RESULT_STYLE = { win: "text-emerald-400", loss: "text-red-400", draw: "text-zinc-400" } as const;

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
    setStatus("Contacting chess.com…");
    const res = await fetch("/api/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username }) });
    if (!res.ok) return setStatus((await res.json()).error);
    await readNdjson(res, (m) => {
      if (m.type === "progress") setStatus(m.message as string);
      if (m.type === "done") setStatus(`Up to date: ${m.total} games (${m.added} new).`);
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
  const shown = games.filter((g) => (!opening || g.opening === opening || g.opening.startsWith(opening + " ")) && (!timeClass || g.timeClass === timeClass));
  const tags = Object.entries(profile?.mistakeTags ?? {}).sort((a, b) => b[1] - a[1]);
  const maxTag = tags[0]?.[1] ?? 1;

  return (
    <div className="w-full max-w-6xl mx-auto p-4 space-y-6">
      <header className="flex flex-wrap items-center gap-3">
        <Link href="/" className="text-sky-400 text-sm">Blindspot</Link>
        <h1 className="text-2xl font-bold">{username}</h1>
        {username !== "sample_player" && (
          <button onClick={refresh} className="ml-auto px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-sm">Sync games from chess.com</button>
        )}
      </header>
      {status && <p className="text-sm text-zinc-400">{status}</p>}

      {profile && profile.reviewedGames > 0 && <BlindspotTrainer username={username} version={version} />}

      {profile && profile.games > 0 && (
        <div className="grid md:grid-cols-3 gap-4">
          <Card title="Record">
            <p className="text-2xl font-semibold">
              <span className="text-emerald-400">{profile.results.win}</span> / <span className="text-zinc-400">{profile.results.draw}</span> / <span className="text-red-400">{profile.results.loss}</span>
            </p>
            <ul className="text-sm text-zinc-400 mt-2 space-y-0.5">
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
          <Card title="Time usage">
            <ul className="text-sm text-zinc-300 space-y-0.5">
              {Object.entries(profile.time.avgSecondsPerMove).map(([k, v]) => <li key={k}>{k}: {v}s per move</li>)}
              <li>Fell below 10% of your clock in <b>{Math.round(profile.time.timeTroubleRate * 100)}%</b> of games</li>
              <li>Losses on time: <b>{profile.time.lossesOnTime}</b></li>
            </ul>
          </Card>
          <Card title={`Mistake patterns (${profile.reviewedGames} reviewed games)`} className="md:col-span-1">
            {tags.length === 0 && <p className="text-sm text-zinc-400">Review some games and Blindspot starts spotting your recurring patterns.</p>}
            <ul className="space-y-1">
              {tags.slice(0, 7).map(([t, c]) => (
                <li key={t} className="text-sm">
                  <div className="flex justify-between"><span>{TAG_LABEL[t] ?? t}</span><span className="text-zinc-400">{c}</span></div>
                  <div className="h-1.5 bg-zinc-800 rounded"><div className="h-full rounded bg-violet-500" style={{ width: `${(c / maxTag) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
            {games.some((g) => !g.analyzed && g.userColor) && (
              <button disabled={!!batch} onClick={() => analyzeRecent(10)} className="mt-3 text-xs px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50">
                {batch ? `Analyzing ${batch.done}/${batch.total}…` : "Analyze my 10 most recent unreviewed games"}
              </button>
            )}
          </Card>
          <Card title="Openings" className="md:col-span-3">
            <table className="w-full text-sm">
              <thead className="text-zinc-500 text-left"><tr><th className="font-normal">Opening</th><th className="font-normal">As</th><th className="font-normal">Games</th><th className="font-normal">Score</th><th /></tr></thead>
              <tbody>
                {openings.slice(0, 12).map((o) => (
                  <tr key={o.color + o.name} className="border-t border-zinc-800">
                    <td className="py-1" title={Object.entries(o.variations ?? {}).sort((a, b) => b[1] - a[1]).map(([v, c]) => `${v} (${c})`).join("\n")}>
                      {o.name} <span className="text-zinc-500 text-xs">{Object.keys(o.variations ?? {}).length} lines</span>
                    </td>
                    <td>{o.color === "w" ? "White" : "Black"}</td>
                    <td>{o.games}</td>
                    <td className="py-1">
                      <div className="flex items-center gap-2">
                        <div className="flex h-2 w-28 rounded overflow-hidden bg-zinc-800" title={`${o.wins} wins, ${o.draws} draws, ${o.losses} losses`}>
                          <div className="bg-emerald-500" style={{ width: `${(o.wins / o.games) * 100}%` }} />
                          <div className="bg-zinc-500" style={{ width: `${(o.draws / o.games) * 100}%` }} />
                          <div className="bg-red-500" style={{ width: `${(o.losses / o.games) * 100}%` }} />
                        </div>
                        <span className="text-zinc-400 tabular-nums">{Math.round(((o.wins + o.draws / 2) / o.games) * 100)}%</span>
                      </div>
                    </td>
                    <td><button className="text-xs text-sky-400" onClick={() => setOpening(o.name)}>show games</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      <section>
        <div className="flex flex-wrap gap-2 items-center mb-2">
          <h2 className="text-lg font-semibold mr-2">Games ({shown.length}){shown.length > 200 && <span className="ml-2 text-xs font-normal text-zinc-500">showing the 200 most recent</span>}</h2>
          <select value={timeClass} onChange={(e) => setTimeClass(e.target.value)} className="bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-sm">
            <option value="">All time controls</option>
            {[...new Set(games.map((g) => g.timeClass))].map((t) => <option key={t}>{t}</option>)}
          </select>
          {opening && <button onClick={() => setOpening("")} className="text-sm px-2 py-1 rounded bg-zinc-800">{opening} ✕</button>}
        </div>
        {loadedVersion < 0 && <p className="text-sm text-zinc-400">Loading your games…</p>}
        {loadedVersion >= 0 && games.length === 0 && <p className="text-sm text-zinc-400">No games stored yet. Sync from chess.com to begin.</p>}
        <div className="divide-y divide-zinc-800 rounded border border-zinc-800">
          {shown.slice(0, 200).map((g) => {
            const opp = g.userColor === "w" ? g.black : g.white;
            return (
              <Link key={g.id} href={`/review/${username}/${g.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 hover:bg-zinc-900 text-sm">
                <span className={`w-10 font-semibold ${g.userResult ? RESULT_STYLE[g.userResult] : ""}`}>{g.userResult ?? "—"}</span>
                <span className="w-4">{g.userColor === "w" ? "♔" : "♚"}</span>
                <span className="w-44 truncate">vs {opp.username} ({opp.rating})</span>
                <span className="flex-1 truncate text-zinc-400">{g.opening}</span>
                <span className="text-zinc-500">{g.timeControl} · {g.moves} moves</span>
                <span className="text-zinc-500 w-24 text-right">{new Date(g.endTime * 1000).toLocaleDateString()}</span>
                <span className={`text-xs w-16 text-right ${g.analyzed ? "text-sky-400" : "text-zinc-600"}`}>{g.analyzed ? "reviewed" : "review →"}</span>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function Card({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 ${className}`}>
      <h3 className="text-xs uppercase tracking-wide text-zinc-500 mb-2">{title}</h3>
      {children}
    </div>
  );
}

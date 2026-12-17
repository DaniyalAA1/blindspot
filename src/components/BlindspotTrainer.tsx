"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import MiniBoard from "./MiniBoard";
import type { Classification } from "@/lib/types";
import { CLASS_STYLE, TAG_HINT, TAG_LABEL, pickNextPuzzle, type PuzzleInfo } from "@/lib/ui";

interface Moment {
  gameId: string;
  ply: number;
  san: string;
  moveNumber: number;
  color: "w" | "b";
  classification: Classification;
  winLoss: number;
  phase: string;
  tags: string[];
  fen: string;
  bestSan: string;
  opening: string;
  endTime: number;
  opponent: string;
  puzzle: PuzzleInfo | null;
}

const TIME_TAGS = new Set(["rushed", "overthinking", "time-trouble"]);

/** Your own mistakes, grouped by pattern, each one a "find the better move" puzzle. */
export default function BlindspotTrainer({ username, version }: { username: string; version: number }) {
  const router = useRouter();
  const [moments, setMoments] = useState<Moment[] | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [now] = useState(() => Date.now());

  // A plan item can open the trainer on one pattern: /player/<user>?pattern=missed-punish#trainer
  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("pattern");
    if (p) setTag(p); // eslint-disable-line react-hooks/set-state-in-effect -- read once from the URL after mount
  }, []);

  useEffect(() => {
    let alive = true;
    fetch(`/api/moments?username=${encodeURIComponent(username)}`)
      .then((r) => r.json())
      .then((m) => { if (alive) setMoments(Array.isArray(m) ? m : []); });
    return () => { alive = false; };
  }, [username, version]);

  const groups = useMemo(() => {
    const by: Record<string, Moment[]> = {};
    for (const m of moments ?? []) for (const t of m.tags) if (!TIME_TAGS.has(t)) (by[t] ??= []).push(m);
    // "Positional" is the catch-all, so concrete patterns come first.
    return Object.entries(by).sort((a, b) => (a[0] === "positional" ? 1 : 0) - (b[0] === "positional" ? 1 : 0) || b[1].length - a[1].length);
  }, [moments]);

  if (!moments) return null;
  if (!moments.length) {
    return (
      <section className="panel p-5">
        <h2 className="font-display text-xl font-semibold">Train your blindspots</h2>
        <p className="text-sm text-zinc-400 mt-2">Review a few games and your own mistakes turn into puzzles here.</p>
      </section>
    );
  }

  const active = (tag && groups.some(([t]) => t === tag) ? tag : null) ?? groups[0]?.[0] ?? null;
  const list = groups.find(([t]) => t === active)?.[1] ?? [];
  const href = (m: Moment) => `/review/${username}/${m.gameId}?ply=${m.ply}`;
  const random = () => {
    const pool = list.length ? list : moments;
    const m = pool[Math.floor(Math.random() * pool.length)];
    router.push(href(m));
  };
  const fresh = moments.filter((m) => !m.puzzle).length;
  const due = moments.filter((m) => m.puzzle && m.puzzle.due <= now).length;
  const mastered = moments.filter((m) => m.puzzle && m.puzzle.streak >= 3).length;
  const next = pickNextPuzzle(moments, undefined, now);

  return (
    <section className="panel relative overflow-hidden p-5 space-y-4 animate-[fadeUp_450ms_80ms_ease-out_both]">
      <div className="absolute -top-24 -left-16 w-72 h-72 rounded-full bg-violet-600/25 blur-3xl pointer-events-none" />
      <div className="absolute -bottom-24 right-0 w-72 h-72 rounded-full bg-fuchsia-600/10 blur-3xl pointer-events-none" />
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight">Train your blindspots</h2>
          <p className="text-sm text-zinc-400">{moments.length} positions from your own games</p>
        </div>
        <div className="flex gap-2 text-xs">
          <Stat n={fresh} label="new" cls="text-zinc-200" />
          <Stat n={due} label="due" cls="text-amber-300" />
          <Stat n={mastered} label="mastered" cls="text-emerald-300" />
        </div>
        <div className="relative ml-auto flex gap-2">
          <button onClick={random} className="px-3.5 py-2 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 text-sm transition-colors">
            🎲 Random {active ? TAG_LABEL[active]?.toLowerCase() ?? active : ""}
          </button>
          {next && (
            <Link href={`${href(next)}&train=1`} className="btn-primary px-4 py-2 text-sm">
              🎯 Practice{due ? ` (${due} due)` : ""}
            </Link>
          )}
        </div>
      </div>
      <div className="relative flex flex-wrap gap-1.5">
        {groups.map(([t, ms]) => (
          <button key={t} onClick={() => setTag(t)}
            className={`px-3 py-1 rounded-full text-xs border transition-all ${t === active ? "bg-violet-500 border-violet-400 text-white shadow-md shadow-violet-900/60" : "bg-white/[0.03] border-white/10 text-zinc-300 hover:border-violet-400/50 hover:text-white"}`}>
            {TAG_LABEL[t] ?? t} <span className="opacity-70">{ms.length}</span>
          </button>
        ))}
      </div>
      {active && <p className="relative text-sm text-zinc-300">{TAG_HINT[active] ?? ""}</p>}
      <div className="relative grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
        {list.slice(0, 12).map((m) => (
          <Link key={`${m.gameId}-${m.ply}`} href={`${href(m)}&train=1`} className="group relative rounded-xl bg-zinc-900/70 border border-white/5 hover:border-violet-400/60 hover:-translate-y-1 hover:shadow-xl hover:shadow-violet-950/60 p-1.5 transition-all duration-200">
            <MiniBoard fen={m.fen} orientation={m.color === "b" ? "black" : "white"} className="group-hover:opacity-90" />
            {m.puzzle && (
              <span className={`absolute top-2.5 right-2.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full shadow ${m.puzzle.due <= now ? "bg-amber-400 text-zinc-950" : "bg-emerald-500 text-zinc-950"}`}
                title={m.puzzle.due <= now ? "Due for review" : `Solved ${m.puzzle.streak}× in a row`}>
                {m.puzzle.due <= now ? "↻ due" : `✓ ${m.puzzle.streak}`}
              </span>
            )}
            <div className="mt-1.5 text-xs flex items-baseline justify-between gap-1">
              <span className="font-semibold truncate">
                {m.moveNumber}{m.color === "w" ? "." : "…"} {m.san}<span style={{ color: CLASS_STYLE[m.classification].color }}>{CLASS_STYLE[m.classification].symbol}</span>
              </span>
              <span className="text-zinc-500">−{m.winLoss}%</span>
            </div>
            <div className="text-[11px] text-zinc-500 truncate">{m.color === "w" ? "White" : "Black"} to move · vs {m.opponent}</div>
          </Link>
        ))}
      </div>
    </section>
  );
}

function Stat({ n, label, cls }: { n: number; label: string; cls: string }) {
  return (
    <span className="px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/5">
      <b className={`text-sm ${cls}`}>{n}</b> <span className="text-zinc-500">{label}</span>
    </span>
  );
}

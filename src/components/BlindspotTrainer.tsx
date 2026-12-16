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
      <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
        <h2 className="text-xs uppercase tracking-wide text-zinc-500">Train your blindspots</h2>
        <p className="text-sm text-zinc-400 mt-2">Review a few games and your own mistakes turn into puzzles here.</p>
      </section>
    );
  }

  const active = tag ?? groups[0]?.[0] ?? null;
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
    <section className="rounded-lg border border-zinc-800 bg-gradient-to-b from-violet-950/30 to-zinc-900/50 p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xs uppercase tracking-wide text-zinc-400">Train your blindspots</h2>
        <span className="text-xs text-zinc-500">
          {moments.length} positions from your games · <b className="text-zinc-300">{fresh}</b> new · <b className="text-amber-300">{due}</b> due · <b className="text-emerald-300">{mastered}</b> mastered
        </span>
        <div className="ml-auto flex gap-2">
          <button onClick={random} className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-sm">
            🎲 Random {active ? TAG_LABEL[active]?.toLowerCase() ?? active : ""}
          </button>
          {next && (
            <Link href={`${href(next)}&train=1`} className="px-3 py-1.5 rounded bg-violet-600 hover:bg-violet-500 text-sm font-semibold">
              🎯 Practice{due ? ` (${due} due)` : ""}
            </Link>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {groups.map(([t, ms]) => (
          <button key={t} onClick={() => setTag(t)}
            className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${t === active ? "bg-violet-600 border-violet-500 text-white" : "bg-zinc-900 border-zinc-700 text-zinc-300 hover:border-zinc-500"}`}>
            {TAG_LABEL[t] ?? t} <span className="opacity-70">{ms.length}</span>
          </button>
        ))}
      </div>
      {active && <p className="text-sm text-zinc-300">{TAG_HINT[active] ?? ""}</p>}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
        {list.slice(0, 12).map((m) => (
          <Link key={`${m.gameId}-${m.ply}`} href={`${href(m)}&train=1`} className="group relative rounded-md bg-zinc-900 border border-zinc-800 hover:border-violet-500 p-1.5 transition-colors">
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

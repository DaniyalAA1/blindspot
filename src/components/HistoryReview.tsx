"use client";
import { useEffect, useRef, useState } from "react";
import type { BackfillStatus } from "@/lib/backfill";

const fmtEta = (s: number) => {
  if (s < 90) return "about a minute";
  const m = Math.round(s / 60);
  if (m < 60) return `about ${m} min`;
  const h = Math.floor(m / 60);
  return `about ${h}h ${String(m % 60).padStart(2, "0")}m`;
};

// The whole-history review: start or pause it, and watch it go. Calls onFinished when a run ends.
export default function HistoryReview({ username, onFinished }: { username: string; onFinished: () => void }) {
  const [s, setS] = useState<BackfillStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const was = useRef<string | null>(null);
  const finished = useRef(onFinished);
  useEffect(() => { finished.current = onFinished; }, [onFinished]);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const r = await fetch(`/api/backfill?username=${encodeURIComponent(username)}`).then((x) => x.json()).catch(() => null);
      if (!alive) return;
      if (r && !r.error) {
        if (was.current === "running" && r.state !== "running") finished.current();
        was.current = r.state;
        setS(r);
      }
      timer = setTimeout(poll, r?.state === "running" ? 4000 : 30000);
    };
    poll();
    return () => { alive = false; clearTimeout(timer); };
  }, [username, busy]);

  const act = async (action: "start" | "pause") => {
    setBusy(true);
    await fetch("/api/backfill", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, action }) });
    setBusy(false);
  };

  if (!s || !s.eligible) return null;
  const left = s.eligible - s.reviewed;
  const pct = Math.round((s.reviewed / s.eligible) * 100);
  const running = s.state === "running";
  if (!left && !running && s.state !== "done") return null;

  return (
    <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <div className="text-sm font-semibold">Review your whole history</div>
        <div className="text-xs text-zinc-400">{s.reviewed.toLocaleString()} of {s.eligible.toLocaleString()} games reviewed ({pct}%)</div>
        <div className="ml-auto">
          {running ? (
            <button disabled={busy} onClick={() => act("pause")} className="text-xs px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-50">⏸ Pause</button>
          ) : left > 0 ? (
            <button disabled={busy} onClick={() => act("start")} className="text-xs px-3 py-1.5 rounded-lg bg-violet-500/15 text-violet-200 border border-violet-400/30 hover:bg-violet-500/25 disabled:opacity-50">
              {s.thisRun || s.state === "paused" ? "▶ Resume" : `▶ Review all ${left.toLocaleString()} games`}
            </button>
          ) : null}
        </div>
      </div>
      <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
        <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-400 transition-[width] duration-700" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-xs text-zinc-400">
        {running
          ? <>Reviewing {s.current ?? "…"}. {s.thisRun} done this run, {s.mistakes} mistakes found{s.etaSeconds ? `, ${fmtEta(s.etaSeconds)} left` : ""}. Patterns and lessons update every 25 games.</>
          : s.state === "done"
            ? <>Done: {s.thisRun.toLocaleString()} games reviewed this run, {s.mistakes.toLocaleString()} mistakes found. Your patterns and lessons now use your whole history.</>
            : s.state === "paused"
              ? <>Paused. {s.thisRun} reviewed this run; nothing is lost, resume any time.</>
              : s.state === "error"
                ? <>Stopped after repeated engine errors: {s.lastError}</>
                : <>Stockfish reviews every game, newest first, at a quicker depth (12) in the background. Pages stay usable; open any game for a full-depth review.</>}
      </p>
    </div>
  );
}

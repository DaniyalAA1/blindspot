"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { RefreshStatus } from "@/lib/refresh";

/** Pages fire this after an import that started a refresh; the banner fires REFRESHED when it ends. */
export const REFRESH_STARTED = "blindspot:refresh";
export const REFRESHED = "blindspot:refreshed";

const PLAYER_PAGES = new Set(["player", "train", "clock", "openings", "review"]);
const userFromPath = (p: string | null) => {
  const [, page, user] = (p ?? "").split("/");
  return PLAYER_PAGES.has(page) && user ? decodeURIComponent(user).toLowerCase() : null;
};
const seenKey = (u: string) => `blindspot-refresh-seen-${u}`;

/** Shows the background refresh (new reviews, clock report, openings) on every page of a player. */
export default function RefreshBanner() {
  const username = userFromPath(usePathname());
  const [status, setStatus] = useState<RefreshStatus | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [tick, setTick] = useState(0);
  const [waitSince, setWaitSince] = useState<number | null>(null);
  const last = useRef<RefreshStatus["state"] | null>(null);

  useEffect(() => {
    const on = () => { setWaitSince(Date.now()); setTick((t) => t + 1); };
    window.addEventListener(REFRESH_STARTED, on);
    return () => window.removeEventListener(REFRESH_STARTED, on);
  }, []);

  useEffect(() => {
    if (!username) return;
    let alive = true;
    fetch(`/api/refresh?username=${encodeURIComponent(username)}`).then((r) => r.json()).then((s: RefreshStatus) => {
      if (!alive) return;
      if (last.current === "running" && s.state !== "running") window.dispatchEvent(new Event(REFRESHED));
      last.current = s.state;
      setStatus(s);
      const seen = Number(window.localStorage.getItem(seenKey(username)) || 0);
      setShowDone(s.state === "done" && !!s.finishedAt && s.finishedAt !== seen && Date.now() - s.finishedAt < 30 * 60_000 && s.summary.length > 0);
    }).catch(() => {});
    return () => { alive = false; };
  }, [username, tick]);

  // Poll while a refresh runs, or briefly while waiting for one that an import just started.
  useEffect(() => {
    if (!status) return;
    const waiting = waitSince !== null && status.startedAt < waitSince && Date.now() - waitSince < 20_000;
    if (status.state !== "running" && !waiting) return;
    const t = setTimeout(() => setTick((x) => x + 1), 2500);
    return () => clearTimeout(t);
  }, [status, waitSince]);

  if (!username || !status) return null;

  const resume = async () => {
    await fetch("/api/refresh", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username }) });
    setWaitSince(Date.now());
    setTick((t) => t + 1);
  };
  const dismiss = () => {
    if (status.finishedAt) window.localStorage.setItem(seenKey(username), String(status.finishedAt));
    setShowDone(false);
  };

  if (status.state === "running") {
    const i = status.tasks.findIndex((t) => t.state === "running");
    const current = status.tasks[i];
    const pct = status.progress ? Math.round((status.progress.done / Math.max(1, status.progress.total)) * 100) : null;
    const overall = ((status.tasks.filter((t) => t.state === "done" || t.state === "error").length + (pct ?? 0) / 100) / Math.max(1, status.tasks.length)) * 100;
    return (
      <Shell>
        <span className="relative flex w-2.5 h-2.5"><span className="absolute inline-flex w-full h-full rounded-full bg-sky-400 opacity-75 animate-ping" /><span className="relative inline-flex w-2.5 h-2.5 rounded-full bg-sky-400" /></span>
        <span className="text-zinc-200">Updating your training with your new games</span>
        {current && <span className="text-zinc-400">· step {i + 1} of {status.tasks.length}: {current.label}{pct !== null ? ` (${pct}%)` : "…"}</span>}
        <div className="ml-auto w-40 h-1.5 rounded-full bg-zinc-800 overflow-hidden hidden sm:block"><div className="h-full bg-gradient-to-r from-sky-400 to-violet-400 transition-all" style={{ width: `${overall}%` }} /></div>
      </Shell>
    );
  }
  if (status.state === "interrupted") {
    return (
      <Shell>
        <span className="text-amber-200">An update of your training was interrupted (the server restarted).</span>
        <button onClick={resume} className="ml-auto px-3 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-100">Resume</button>
      </Shell>
    );
  }
  if (showDone) {
    return (
      <Shell>
        <span className="text-emerald-300">✓ Training updated</span>
        <span className="text-zinc-300 min-w-0">{status.summary.join(" ")}</span>
        <button onClick={dismiss} className="ml-auto shrink-0 text-zinc-400 hover:text-white" aria-label="Dismiss">✕</button>
      </Shell>
    );
  }
  return null;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="border-b border-white/5 bg-zinc-900/70 backdrop-blur-xl animate-[fadeUp_250ms_ease-out_both]">
      <div className="max-w-[1400px] mx-auto px-4 py-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">{children}</div>
    </div>
  );
}

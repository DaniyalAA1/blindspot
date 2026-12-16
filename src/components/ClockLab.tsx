"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import Board, { type BoardArrow } from "./Board";
import type { ClockReport, JudgedThink, ThinkStats } from "@/lib/clock";
import { checksAndCaptures } from "@/lib/facts";
import { playUci, readNdjson } from "@/lib/ui";
import { playSound, soundForSan } from "@/lib/sound";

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
const num = (m: { moveNumber: number; color: "w" | "b" }, san: string) => `${m.moveNumber}${m.color === "w" ? "." : "…"}${san}`;
const puzzleId = (m: JudgedThink) => `tm-${m.gameId}-${m.ply}`.toLowerCase().replace(/[^a-z0-9-]/g, "");

interface Verdict { san: string; isBest: boolean; winLoss: number; bestSan: string | null }

export default function ClockLab({ username }: { username: string }) {
  const [report, setReport] = useState<ClockReport | null>(null);
  const [insights, setInsights] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/clock?username=${encodeURIComponent(username)}`).then((r) => r.json()).then((d) => {
      if (!alive) return;
      setReport(d.report);
      setInsights(d.insights ?? []);
      setLoaded(true);
    });
    return () => { alive = false; };
  }, [username]);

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
          <button onClick={() => scan(200)} className="btn-primary px-5 py-2">Analyze my last 200 games</button>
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

          <SpotItFast username={username} report={report} />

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
            <button onClick={() => scan(200)} disabled={!!progress} className="underline hover:text-zinc-300">rescan</button>{" · "}
            <button onClick={() => scan(500)} disabled={!!progress} className="underline hover:text-zinc-300">scan 500 games</button>
          </p>
        </>
      )}
    </div>
  );
}

/** Timed puzzles from the player's own missed strong moves: find it faster than your long-think line. */
function SpotItFast({ username, report }: { username: string; report: ClockReport }) {
  const pool = report.missedAttacks;
  const [i, setI] = useState(0);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [checking, setChecking] = useState(false);
  const [tries, setTries] = useState(0);
  const [running, setRunning] = useState(false); // the clock starts when the player says go
  const [started, setStarted] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [stopped, setStopped] = useState<number | null>(null);
  const [score, setScore] = useState({ done: 0, fast: 0, found: 0, secs: 0 });
  const [showCct, setShowCct] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const m = pool[i % Math.max(1, pool.length)];
  const limit = m ? report.thresholds[m.timeControl]?.long ?? 10 : 10;
  const solved = !!verdict && (verdict.isBest || verdict.winLoss < 5);

  useEffect(() => {
    if (stopped !== null || !running) return;
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, [stopped, i, running]);

  const cct = useMemo(() => (m ? checksAndCaptures(m.fen) : { checks: [], captures: [] }), [m]);
  if (!m) return null;
  const elapsed = running ? Math.max(0, ((stopped ?? now) - started) / 1000) : 0;
  const over = elapsed > limit;
  const shown = solved || (verdict && tries >= 2) ? playUci(m.fen, [m.bestUci]) : { fen: m.fen, last: null };

  const onMove = (from: string, to: string, promotion?: string) => {
    if (checking || solved || !running) return false;
    const uci = from + to + (promotion ?? "");
    let san: string;
    try {
      san = new Chess(m.fen).move({ from, to, promotion }).san;
    } catch {
      return false;
    }
    playSound(soundForSan(san));
    setChecking(true);
    const t = (Date.now() - started) / 1000;
    fetch("/api/openings/judge", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, fen: m.fen, uci, leak: puzzleId(m), first: tries === 0 }) })
      .then((r) => r.json())
      .then((j) => {
        setChecking(false);
        const v: Verdict = { san: j.san ?? san, isBest: !!j.isBest, winLoss: j.winLoss ?? 100, bestSan: j.bestSan ?? m.bestSan };
        const ok = v.isBest || v.winLoss < 5;
        playSound(ok ? "good" : "bad");
        setVerdict(v);
        setTries((n) => n + 1);
        if (ok || tries >= 1) {
          setStopped(started + t * 1000); // the clock stops when the move is played, not when the verdict arrives
          setScore((s) => ({ done: s.done + 1, found: s.found + (ok && tries === 0 ? 1 : 0), fast: s.fast + (ok && tries === 0 && t <= limit ? 1 : 0), secs: s.secs + t }));
        }
      })
      .catch(() => setChecking(false));
    return false; // the board shows the position from props: the right answer is played in once judged
  };

  const start = () => {
    setRunning(true);
    setStarted(Date.now());
    setNow(Date.now());
  };

  const next = () => {
    setRunning(true);
    setI((x) => x + 1);
    setVerdict(null);
    setTries(0);
    setShowCct(false);
    setStopped(null);
    setStarted(Date.now());
    setNow(Date.now());
    wrap.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const arrows: BoardArrow[] = shown.last ? [{ from: shown.last.from, to: shown.last.to, color: "green" }] : [];
  const type = TYPE_STYLE[m.bestType];

  return (
    <section ref={wrap} className="panel relative overflow-hidden p-5 animate-[fadeUp_400ms_ease-out_both]">
      <div className="absolute -top-24 -left-16 w-80 h-80 rounded-full bg-violet-600/20 blur-3xl pointer-events-none" />
      <div className="relative grid lg:grid-cols-[minmax(280px,460px)_1fr] gap-6">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm text-zinc-300">{m.color === "w" ? "White" : "Black"} to move · vs {m.opponent}</span>
            <span className={`font-mono text-2xl font-semibold tabular-nums ${stopped !== null ? (solved && elapsed <= limit ? "text-emerald-300" : "text-zinc-300") : over ? "text-red-400" : "text-white"}`}>
              {elapsed.toFixed(1)}s
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
            <div className={`h-full transition-[width] duration-100 ${over ? "bg-red-500" : "bg-gradient-to-r from-emerald-400 to-amber-400"}`} style={{ width: `${Math.min(100, (elapsed / limit) * 100)}%` }} />
          </div>
          <div className="relative">
            <Board fen={shown.fen} orientation={m.color === "b" ? "black" : "white"} lastMove={shown.last} arrows={arrows} onMove={running ? onMove : undefined} />
            {!running && (
              <div className="absolute inset-0 z-30 grid place-items-center rounded-lg bg-zinc-950/60 backdrop-blur-md">
                <button onClick={start} className="btn-primary px-6 py-3 text-lg">▶ Start the clock</button>
              </div>
            )}
          </div>
        </div>
        <div className="space-y-4 min-w-0">
          <div>
            <h2 className="font-display text-2xl font-semibold tracking-tight">Spot it fast</h2>
            <p className="text-sm text-zinc-400">
              Positions from your games where a strong move was there and you missed it. Find it in under <b className="text-zinc-200">{limit}s</b>, your long-think line in {m.timeControl}.
              {" "}Puzzle {(i % pool.length) + 1} of {pool.length}.
            </p>
          </div>

          {running && !verdict && !checking && (
            <div className="space-y-2">
              <p className="text-sm text-zinc-300">Scan in order: <b>checks</b>, <b>captures</b>, <b>threats</b>. Then play your move on the board.</p>
              <button onClick={() => setShowCct((v) => !v)} className="text-xs text-violet-300 hover:text-violet-200">{showCct ? "Hide" : "Stuck? Show"} every check and capture</button>
            </div>
          )}
          {checking && <p className="text-sm text-zinc-400 animate-pulse">Stockfish is checking…</p>}
          {verdict && (
            <div className={`rounded-xl p-4 border ${solved ? "bg-emerald-500/10 border-emerald-400/40" : "bg-red-500/10 border-red-400/40 animate-[shake_380ms_ease-in-out]"}`}>
              {solved
                ? <p className="text-emerald-100"><b>✓ {verdict.san}</b>{verdict.isBest ? " is Stockfish's move" : " works"}, found in {elapsed.toFixed(1)}s{elapsed <= limit ? ". That's under your long-think line." : ". Next time, aim for under " + limit + "s."}</p>
                : tries >= 2 || stopped !== null
                  ? <p className="text-red-100"><b>{verdict.san}</b> gives up {verdict.winLoss}% win chance. The move was <b className="text-emerald-300">{num(m, m.bestSan)}</b>.</p>
                  : <p className="text-red-100"><b>{verdict.san}</b> gives up {verdict.winLoss}% win chance. One more try.</p>}
            </div>
          )}

          {(showCct || stopped !== null) && (
            <div className="space-y-2 text-sm">
              <div><span className="text-zinc-500 mr-2">Checks:</span>{cct.checks.length ? cct.checks.map((c) => <Chip key={c} san={c} best={stopped !== null && c === m.bestSan} />) : <span className="text-zinc-500">none</span>}</div>
              <div><span className="text-zinc-500 mr-2">Captures:</span>{cct.captures.length ? cct.captures.map((c) => <Chip key={c} san={c} best={stopped !== null && c === m.bestSan} />) : <span className="text-zinc-500">none</span>}</div>
            </div>
          )}

          {stopped !== null && (
            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`px-2 py-0.5 rounded-md border text-xs font-semibold ${type.cls}`}>{type.label}</span>
                <span className="text-zinc-300">Stockfish: <b className="font-mono">{m.bestLine.slice(0, 5).join(" ")}</b></span>
              </div>
              <p className="text-zinc-400">
                In the game you thought for <b className="text-zinc-200">{Math.round(m.secs)}s</b> and played <b className="font-mono text-zinc-200">{num(m, m.san)}</b>, giving up {m.winLoss}% win chance.
                {m.bestType === "quiet" ? " The answer was a quiet move: after the forcing moves, ask which piece is worst and what your opponent wants." : m.bestType === "threat" ? " The answer was a threat: a move that attacks a piece that is loose or worth more than the attacker." : ""}
              </p>
              <div className="flex gap-2 pt-1">
                <button onClick={next} className="btn-primary px-4 py-1.5 text-sm">Next position →</button>
                <Link href={`/review/${username}/${m.gameId}?ply=${m.ply}`} className="px-3 py-1.5 rounded-lg text-sm bg-white/5 border border-white/10 hover:bg-white/10">Open the game</Link>
              </div>
            </div>
          )}

          {score.done > 0 && (
            <p className="text-xs text-zinc-400">
              This session: {score.found}/{score.done} found on the first try, {score.fast} under the clock · average {(score.secs / score.done).toFixed(1)}s
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function Chip({ san, best }: { san: string; best: boolean }) {
  return <span className={`inline-block font-mono text-xs px-1.5 py-0.5 rounded-md mr-1 mb-1 ${best ? "bg-emerald-500 text-zinc-950 font-bold" : "bg-white/5 text-zinc-300"}`}>{san}</span>;
}

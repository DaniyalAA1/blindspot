"use client";
// Lessons: the player's most costly mistake concepts, taught one at a time in a chess.com-style
// review layout. The idea (concepts.ts), then examples from their own games (sentences from facts.ts,
// moves from Stockfish), then a test on positions from those games (judged by Stockfish).
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import Board, { type BoardArrow, type BoardBadge } from "./Board";
import AskCoach from "./AskCoach";
import TrainRunner from "./TrainRunner";
import type { LessonExample, LessonsPayload, LessonView } from "@/lib/lessonData";
import type { Classification } from "@/lib/types";
import { CLASS_STYLE, playUci } from "@/lib/ui";
import { playSound, soundForSan } from "@/lib/sound";

type Step = "idea" | "examples" | "test";

const classOf = (winLoss: number): Classification => (winLoss >= 15 ? "blunder" : winLoss >= 10 ? "mistake" : "inaccuracy");
const date = (s: number) => new Date(s * 1000).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" });
function halfLifeText(h: LessonsPayload["halfLife"]) {
  const span = h.days === null ? null : h.days < 75 ? `${Math.round(h.days / 7)} weeks` : h.days < 330 ? `${Math.round(h.days / 30.4)} months` : h.days < 500 ? "year" : `${Math.round(h.days / 365)} years`;
  const rule = span === null ? "Every game counts the same" : `A mistake counts half as much for every ${span} since you made it`;
  if (!h.fitted) return `${rule}, so habits you've fixed sink. (Not enough history yet to fit this to your games.)`;
  if (h.tied) return `${rule}. Tested on ${h.checks} months of your history, your habits have been steady: longer memories predicted your next 90 days only about as well, so the shorter one is used and improvements show up sooner.`;
  return `${rule}: that's the weighting that best predicted your next 90 days, tested on ${h.checks} months of your history${h.gain > 0 ? ` (${h.gain}% better than counting every game the same)` : ""}.`;
}

function ago(s: number, now: number) {
  const days = Math.floor((now - s * 1000) / 86_400_000);
  if (days < 1) return "today";
  if (days < 2) return "yesterday";
  if (days < 45) return `${days} days ago`;
  if (days < 365 * 1.5) return `${Math.round(days / 30)} months ago`;
  return `${Math.round(days / 365)} years ago`;
}

export default function LessonsClient({ username }: { username: string }) {
  const [data, setData] = useState<LessonsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [step, setStep] = useState<Step>("idea");
  const [version, setVersion] = useState(0);
  const [loadedAt, setLoadedAt] = useState(0);

  useEffect(() => {
    let alive = true;
    fetch(`/api/lessons?username=${encodeURIComponent(username)}`)
      .then((r) => (r.ok ? r.json() : r.json().then((e) => Promise.reject(new Error(e.error)))))
      .then((d) => { if (alive) { setData(d); setLoadedAt(Date.now()); } })
      .catch((e) => { if (alive) setError(String(e.message ?? e)); });
    return () => { alive = false; };
  }, [username, version]);

  // Examples being re-checked at full depth: reload the overview once they're likely done.
  useEffect(() => {
    if (!data?.confirming || active !== null) return;
    const t = setTimeout(() => setVersion((v) => v + 1), 30_000);
    return () => clearTimeout(t);
  }, [data, active]);

  const open = (i: number, s: Step = "idea") => {
    setActive(i);
    setStep(s);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="cc min-h-[calc(100vh-3.5rem)]">
      <div className="w-full max-w-[1300px] mx-auto px-4 py-6">
        {error && <p className="text-red-300">{error}</p>}
        {!data && !error && <p className="cc-muted animate-pulse">Finding where your games go wrong…</p>}
        {data && (active === null || !data.lessons[active]
          ? <Overview username={username} data={data} onOpen={open} now={loadedAt} />
          : <Lesson key={active} username={username} lesson={data.lessons[active]} rank={active} step={step} setStep={setStep}
              onBack={() => { setActive(null); setVersion((v) => v + 1); }}
              onNext={active + 1 < data.lessons.length ? () => open(active + 1) : undefined} />)}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- overview

function Overview({ username, data, onOpen, now }: { username: string; data: LessonsPayload; onOpen: (i: number, s?: Step) => void; now: number }) {
  if (!data.lessons.length) {
    return (
      <div className="cc-panel p-6 max-w-2xl space-y-3">
        <Link href={`/player/${username}`} className="text-sm cc-muted hover:text-white">← {username}</Link>
        <h1 className="text-2xl font-extrabold">Your lessons</h1>
        <p className="cc-muted">Lessons are built from the mistakes in your reviewed games. Review a few more games (each one adds its mistakes here) and come back.</p>
        <Link href={`/player/${username}`} className="cc-btn inline-block px-5 py-2.5">Review games</Link>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href={`/player/${username}`} className="text-sm cc-muted hover:text-white">← {username}</Link>
          <h1 className="text-3xl font-extrabold mt-1">Your lessons</h1>
          <p className="cc-muted mt-1">
            Built from {data.mistakes} mistakes in your {data.reviewedGames} reviewed games, grouped by the idea behind them and
            ranked by how many points each one costs you now. Start at the top: that&apos;s where a fix is worth the most.
          </p>
          <p className="text-xs cc-muted mt-2" title="For each month of the past year, Blindspot predicted your next 90 days from the games before it, with different weightings, and kept the one that predicted best (the shortest one within 2% of the best, so improvements show up sooner).">
            {halfLifeText(data.halfLife)}
          </p>
          {data.confirming > 0 && (
            <p className="text-xs cc-muted mt-2 animate-pulse">
              Re-checking {data.confirming} example game{data.confirming === 1 ? "" : "s"} at full engine depth; this page updates when that&apos;s done.
            </p>
          )}
        </div>
        <button onClick={() => onOpen(0)} className="cc-btn px-6 py-3 text-lg">Start lesson 1</button>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data.lessons.map((l, i) => {
          const done = l.mastery.tried ? Math.round((l.mastery.solved / l.total) * 100) : 0;
          return (
            <div key={l.concept} className={`cc-panel p-5 flex flex-col gap-3 ${i === 0 ? "ring-2 ring-[#81b64c]/70" : ""}`}>
              <div className="flex items-start gap-3">
                <div className="w-12 h-12 shrink-0 grid place-items-center rounded-lg bg-[#3c3a37] text-2xl">{l.info.icon}</div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
                    <span className="cc-muted">Lesson {i + 1}</span>
                    {i === 0 && <span className="text-[#81b64c]">Highest ROI</span>}
                  </div>
                  <h2 className="text-lg font-extrabold leading-tight">{l.info.title}</h2>
                </div>
              </div>
              <p className="text-sm cc-muted">{l.info.principle}</p>
              <div className="grid grid-cols-3 text-center text-sm">
                <Stat label="mistakes" value={l.count} />
                <Stat label="games" value={l.games} />
                <Stat label="points lost" value={l.points} />
              </div>
              <div>
                <div className="flex justify-between text-xs cc-muted mb-1"><span>Share of everything you lost</span><span className="text-white font-bold">{l.share}%</span></div>
                <div className="cc-progress h-2"><div className="h-full bg-[#e6912c]" style={{ width: `${Math.min(100, l.share)}%` }} /></div>
              </div>
              <div>
                <div className="flex justify-between text-xs cc-muted mb-1"><span>Positions solved</span><span className="text-white font-bold">{l.mastery.solved}/{l.total}</span></div>
                <div className="cc-progress h-2"><div className="h-full bg-[#81b64c]" style={{ width: `${done}%` }} /></div>
              </div>
              {l.trend && <Trend trend={l.trend} />}
              <p className="text-xs cc-muted">
                Last happened {ago(l.lastSeen, now)}{l.recentCount ? ` · ${l.recentCount} time${l.recentCount === 1 ? "" : "s"} in the last 90 days` : ""}
              </p>
              <div className="flex gap-2 mt-auto pt-1">
                <button onClick={() => onOpen(i)} className="cc-btn flex-1 py-2.5">{l.mastery.tried ? "Continue" : "Start"}</button>
                {l.items.length > 0 && <button onClick={() => onOpen(i, "test")} className="cc-btn-grey px-4 py-2.5">Test</button>}
                <Link href={`/drills/${encodeURIComponent(username)}?deck=${encodeURIComponent(`con:${l.concept}`)}`} className="cc-btn-grey px-4 py-2.5" title="Drill every position of this idea from your games">Drill</Link>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="cc-panel-2 rounded-lg py-2 mx-0.5">
      <div className="text-lg font-extrabold">{value}</div>
      <div className="text-[11px] cc-muted">{label}</div>
    </div>
  );
}

function Trend({ trend }: { trend: NonNullable<LessonView["trend"]> }) {
  const { status } = trend;
  return (
    <p className={`text-xs font-semibold ${status === "better" ? "text-[#81b64c]" : status === "worse" ? "text-[#fa412d]" : "cc-muted"}`}>
      {status === "better" ? "▼ Fading" : status === "worse" ? "▲ Happening more" : trend.recentRate ? "● Still happening" : "● Not lately"}: {trend.recentRate} per game in the last 90 days,
      {" "}{trend.earlierRate} in {trend.earlierLabel}.
    </p>
  );
}

function ThenNote({ lesson, ex }: { lesson: LessonView; ex: LessonExample }) {
  const t = lesson.trend;
  const years = Math.max(1, Math.round((lesson.lastSeen - ex.date) / (365 * 86_400)));
  return (
    <div className="cc-panel-2 rounded-lg p-3 text-sm">
      <span className="font-bold">The same idea, {years === 1 ? "a year" : `${years} years`} ago.</span>{" "}
      {t
        ? t.status === "better"
          ? `It's fading: ${t.earlierRate} per game in ${t.earlierLabel}, ${t.recentRate} in the last 90 days. Compare this position with the recent ones: what do you see now that you missed then?`
          : t.status === "worse"
            ? `It's happening more now (${t.recentRate} per game in the last 90 days, ${t.earlierRate} in ${t.earlierLabel}). The recent examples show where it still catches you.`
            : `It hasn't gone away (${t.recentRate} per game in the last 90 days, ${t.earlierRate} in ${t.earlierLabel}), so this is a habit, not a one-off.`
        : "Compare it with the recent examples: the same idea in a different position."}
    </div>
  );
}

// ---------------------------------------------------------------- one lesson

function Coach({ children, title }: { children: React.ReactNode; title?: React.ReactNode }) {
  return (
    <div className="flex gap-3 items-start">
      <div className="w-12 h-12 shrink-0 rounded-full bg-[#81b64c] grid place-items-center text-2xl shadow-[0_3px_0_0_#45753c]" aria-hidden>🦉</div>
      <div className="cc-bubble px-4 py-3 flex-1 min-w-0 shadow-lg shadow-black/30">
        {title && <div className="font-extrabold text-[15px] mb-1">{title}</div>}
        <div className="text-[15px] leading-relaxed space-y-2">{children}</div>
      </div>
    </div>
  );
}

function Lesson({ username, lesson: l, rank, step, setStep, onBack, onNext }: {
  username: string; lesson: LessonView; rank: number; step: Step; setStep: (s: Step) => void; onBack: () => void; onNext?: () => void;
}) {
  const [exIdx, setExIdx] = useState(0);
  // The line on the board: what was played, Stockfish's, or one from "Ask the coach" (uci given).
  const [line, setLine] = useState<{ kind: "played" | "best" | "ask"; n: number; uci?: string[] } | null>(null);
  const [testDone, setTestDone] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const ex: LessonExample | undefined = l.exampleViews[step === "idea" ? 0 : exIdx];

  const stop = useCallback(() => { if (timer.current) clearInterval(timer.current); timer.current = null; }, []);
  useEffect(() => stop, [stop]);

  const play = (kind: "played" | "best") => {
    if (!ex) return;
    stop();
    const uci = kind === "played" ? ex.playedLine : ex.bestLine;
    const san = kind === "played" ? ex.playedSan : ex.bestSan2;
    if (!uci.length) return;
    let n = 1;
    setLine({ kind, n });
    playSound(soundForSan(san[0] ?? ""));
    timer.current = setInterval(() => {
      n++;
      if (n > uci.length) return stop();
      setLine({ kind, n });
      playSound(soundForSan(san[n - 1] ?? ""));
    }, 1000);
  };
  const showExample = (i: number) => { stop(); setLine(null); setExIdx(i); };

  // Board state for the idea and example steps.
  let fen = ex?.fen ?? "8/8/8/8/8/8/8/8 w - - 0 1";
  let last: { from: string; to: string } | null = null;
  let badge: BoardBadge | null = null;
  const arrows: BoardArrow[] = [];
  let highlights: string[] = [];
  if (ex) {
    if (line) {
      const uci = (line.kind === "ask" ? line.uci ?? [] : line.kind === "played" ? ex.playedLine : ex.bestLine).slice(0, line.n);
      const r = playUci(ex.fen, uci);
      fen = r.fen;
      last = r.last;
      const first = uci[0];
      if (line.n === 1 && first && line.kind !== "ask") {
        const st = CLASS_STYLE[line.kind === "played" ? classOf(ex.winLoss) : "best"];
        badge = { square: first.slice(2, 4), symbol: st.symbol, color: st.color };
        arrows.push({ from: first.slice(0, 2), to: first.slice(2, 4), color: line.kind === "played" ? "red" : "green" });
      }
    } else {
      highlights = ex.squares;
      for (const a of ex.arrows) arrows.push({ ...a, color: "blue" });
    }
  }
  const lineSan = ex && line && line.kind !== "ask" ? (line.kind === "played" ? ex.playedSan : ex.bestSan2) : [];

  const tabs: { id: Step; label: string }[] = [
    { id: "idea", label: "1 · The idea" },
    { id: "examples", label: `2 · Your games (${l.exampleViews.length})` },
    { id: "test", label: `3 · Test yourself (${l.items.length})` },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button onClick={onBack} className="text-sm cc-muted hover:text-white">← All lessons</button>
        <div className="flex items-center gap-2 text-sm cc-muted">
          <span>Lesson {rank + 1}</span>
          <span>·</span>
          <span>{l.count} mistakes in {l.games} games · {l.points} points lost</span>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="w-14 h-14 grid place-items-center rounded-xl bg-[#3c3a37] text-3xl">{l.info.icon}</div>
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold">{l.info.title}</h1>
          <p className="cc-muted">{l.info.principle}</p>
        </div>
      </div>

      <div className="flex gap-5 border-b border-[#3c3a37] text-sm font-bold">
        {tabs.map((t) => (
          <button key={t.id} data-on={step === t.id} onClick={() => { stop(); setLine(null); setStep(t.id); setTestDone(false); }} className="cc-tab pb-2">{t.label}</button>
        ))}
      </div>

      {step === "test" ? (
        <div className="max-w-[1000px]">
          {l.items.length === 0 ? (
            <div className="cc-panel p-5 space-y-3">
              <Coach title="All caught up">Every position in this lesson is solved and not due yet. They come back on a schedule (1, 3, 7, 21 days) so the idea sticks.</Coach>
              {onNext && <button onClick={onNext} className="cc-btn px-5 py-2.5">Next lesson →</button>}
            </div>
          ) : (
            <div className="space-y-4">
              {!testDone && <Coach title="Your turn">These are positions from your own games where this idea decided the move. Before you move, ask: <b>{l.info.ask[0]}</b></Coach>}
              <TrainRunner username={username} items={l.items} onFinished={() => setTestDone(true)} restartLabel="Back to the lesson" onRestart={() => { setTestDone(false); setStep("idea"); }} />
              {testDone && (
                <div className="flex gap-3">
                  <button onClick={onBack} className="cc-btn-grey px-5 py-2.5">All lessons</button>
                  {onNext && <button onClick={onNext} className="cc-btn px-5 py-2.5">Next lesson →</button>}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(300px,560px)_1fr]">
          <div className="space-y-2 lg:sticky lg:top-16 lg:self-start">
            {ex ? (
              <>
                <Board fen={fen} orientation={ex.color === "b" ? "black" : "white"} arrows={arrows} highlights={highlights} lastMove={last} badge={badge} />
                {line && (
                  <div className="flex flex-wrap gap-1.5 text-sm">
                    {lineSan.map((s, i) => (
                      <button key={i} onClick={() => { stop(); setLine({ kind: line.kind, n: i + 1 }); }}
                        className={`px-2 py-0.5 rounded font-mono ${i + 1 === line.n ? (line.kind === "played" ? "bg-[#fa412d] text-white" : "bg-[#81b64c] text-white") : "bg-[#3c3a37] cc-muted"}`}>{s}</button>
                    ))}
                    <button onClick={() => { stop(); setLine(null); }} className="px-2 py-0.5 rounded bg-[#3c3a37] cc-muted hover:text-white">↺ reset</button>
                  </div>
                )}
              </>
            ) : <div className="cc-panel p-6 cc-muted">No example position.</div>}
          </div>

          <div className="space-y-4">
            {step === "idea" && (
              <>
                <Coach title={l.info.principle}><p>{l.info.idea}</p></Coach>
                <div className="cc-panel p-4 space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider cc-muted">Ask yourself before every move</h3>
                  <ul className="space-y-1.5">
                    {l.info.ask.map((q) => <li key={q} className="flex gap-2"><span className="text-[#81b64c] font-bold">✓</span><span>{q}</span></li>)}
                  </ul>
                </div>
                <div className="cc-panel p-4 grid grid-cols-3 gap-2 text-center">
                  <Stat label="times in your games" value={l.count} />
                  <Stat label="points it cost" value={l.points} />
                  <Stat label="of all you lost" value={`${l.share}%`} />
                </div>
                {l.trend && <Trend trend={l.trend} />}
                {ex && <p className="text-sm cc-muted">On the board: your game against {ex.opponent}, before {ex.moveLabel}.{ex.squares.length || ex.arrows.length ? " The squares and moves that matter are marked." : ""}</p>}
                <button onClick={() => setStep("examples")} className="cc-btn w-full py-3 text-lg">See it in your games</button>
              </>
            )}

            {step === "examples" && ex && (
              <>
                <div className="flex items-center justify-between">
                  <div className="text-sm cc-muted">
                    {ex.era === "then" ? "Then vs now · " : ""}Example {exIdx + 1} of {l.exampleViews.length} · vs {ex.opponent} · {date(ex.date)}
                    {!ex.deep && (ex.era === "then"
                      ? <span className="ml-2 text-[11px] text-[#e6912c]" title="This game had the quick history review (Stockfish depth 12). Open the full game review to re-review it at full depth.">quick review</span>
                      : <span className="ml-2 text-[11px] text-[#e6912c]" title="This game had the quick history review. It's being re-reviewed at full depth now; the example may change when you come back.">quick review · re-checking</span>)}
                  </div>
                  <Link href={ex.gameHref} className="text-sm text-[#81b64c] hover:underline">Full game review ↗</Link>
                </div>
                {ex.era === "then" && <ThenNote lesson={l} ex={ex} />}
                <Coach title={
                  <span className="flex items-center gap-2">
                    <span className="font-mono">{ex.moveLabel}</span>
                    <span className="text-xs font-extrabold px-1.5 py-0.5 rounded-full text-white" style={{ background: CLASS_STYLE[classOf(ex.winLoss)].color }}>
                      {CLASS_STYLE[classOf(ex.winLoss)].symbol} {CLASS_STYLE[classOf(ex.winLoss)].label}
                    </span>
                  </span>
                }>
                  {ex.notes.map((n, i) => <p key={i}>{n}</p>)}
                </Coach>
                <div className="flex flex-wrap gap-3">
                  <button onClick={() => play("played")} className="cc-btn-grey px-4 py-2.5">▶ What you played</button>
                  <button onClick={() => play("best")} className="cc-btn px-4 py-2.5">★ The better move</button>
                </div>
                <div className="cc-panel p-4 text-sm">
                  <span className="font-bold text-[#81b64c]">The idea here: </span>
                  <span className="cc-muted">{l.info.principle}</span>
                </div>
                <CoachTakeBox key={ex.key} username={username} concept={l.concept} exampleKey={ex.key} />
                <AskCoach key={`ask-${ex.key}`} tone="cc" username={username} id={ex.gameId} ply={ex.ply} label={`before ${ex.moveLabel}`}
                  mover={ex.color === "w" ? "White" : "Black"}
                  shown={line?.kind === "ask" && line.uci ? { uci: line.uci[0], plies: line.n } : null}
                  onShowLine={(uci, plies) => { stop(); setLine(plies ? { kind: "ask", n: plies, uci } : null); }} />
                <div className="flex gap-3 pt-1">
                  <button disabled={exIdx === 0} onClick={() => showExample(exIdx - 1)} className="cc-btn-grey px-4 py-2.5 disabled:opacity-40">‹ Previous</button>
                  {exIdx + 1 < l.exampleViews.length
                    ? <button onClick={() => showExample(exIdx + 1)} className="cc-btn flex-1 py-2.5">Next example</button>
                    : <button onClick={() => { stop(); setStep("test"); }} className="cc-btn flex-1 py-2.5">Test yourself</button>}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface Take { text: string[]; source: string; model: string; dropped: number }

/** The free AI coach links this moment to the lesson's idea, on request (cached on the server). */
function CoachTakeBox({ username, concept, exampleKey }: { username: string; concept: string; exampleKey: string }) {
  const [take, setTake] = useState<Take | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ask = async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/lessons/take", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, concept, key: exampleKey }) });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error);
      setTake(d.take);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  if (!take) {
    return (
      <div className="space-y-1">
        <button onClick={ask} disabled={busy} className="cc-btn-grey px-4 py-2 text-sm">{busy ? "The coach is thinking…" : "🦉 Coach's take: how this connects to the idea"}</button>
        {err && <p className="text-xs text-[#fa412d]">{err}</p>}
      </div>
    );
  }
  return (
    <div className="cc-panel p-4 space-y-2">
      <h3 className="text-xs font-bold uppercase tracking-wider cc-muted">Coach&apos;s take</h3>
      {take.text.map((t, i) => <p key={i} className="text-[15px] leading-relaxed">{t}</p>)}
      <p className="text-[11px] cc-muted" title="The AI only explains the facts and engine lines it was given; sentences naming moves we couldn't verify are removed.">
        source: {take.source} ({take.model}){take.dropped ? ` · ${take.dropped} sentence${take.dropped > 1 ? "s" : ""} removed: named moves we couldn't verify` : ""}
      </p>
    </div>
  );
}

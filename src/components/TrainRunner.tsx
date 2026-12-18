"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import AskCoach from "./AskCoach";
import { Chess } from "chess.js";
import Board, { type BoardArrow } from "./Board";
import { checksAndCaptures, tacticMotif, type Motif } from "@/lib/facts";
import { MOTIF_LESSON } from "@/lib/motifs";
import type { TrainChoice, TrainItem, TrainSource } from "@/lib/training";
import { playUci } from "@/lib/ui";
import { playSound, soundForSan } from "@/lib/sound";

export const SOURCE_STYLE: Record<TrainSource, { label: string; cls: string; dot: string }> = {
  blindspot: { label: "Your mistakes", cls: "bg-rose-500/15 text-rose-200 border-rose-400/30", dot: "bg-rose-400" },
  opening: { label: "Opening habits", cls: "bg-violet-500/15 text-violet-200 border-violet-400/30", dot: "bg-violet-400" },
  clock: { label: "Spot it fast", cls: "bg-amber-500/15 text-amber-200 border-amber-400/30", dot: "bg-amber-400" },
  quiet: { label: "Pick a plan", cls: "bg-sky-500/15 text-sky-200 border-sky-400/30", dot: "bg-sky-400" },
};

/** Maia's verdict on a position, shown once it is answered: is this a blindspot, or just hard for your level? */
function LevelNote({ item, model }: { item: TrainItem; model?: number }) {
  if (item.learnable === null || item.learnable === undefined || !model) return null;
  const pct = item.learnable < 0.01 ? "under 1" : String(Math.round(item.learnable * 100));
  const [tone, text] = item.learnable >= 0.5
    ? ["text-rose-200 bg-rose-500/10 border-rose-400/30", `🎯 A blindspot: ${pct}% of players at your level (Lichess ${model}) find this move. Most of your peers get it, so it's a gap worth closing.`]
    : item.learnable >= 0.2
      ? ["text-zinc-200 bg-white/[0.04] border-white/10", `${pct}% of players at your level (Lichess ${model}) find this move.`]
      : ["text-amber-200 bg-amber-500/10 border-amber-400/30", `Hard for your level: only ${pct}% of players at your level (Lichess ${model}) find this. Good to know, less urgent than your blindspots.`];
  return <p className={`text-sm rounded-lg border px-3 py-2 ${tone}`} title="Maia: a network trained on human games, predicting what players at a rating play">{text}</p>;
}

export interface TrainResult { item: TrainItem; solved: boolean; secs: number; fast: boolean }

interface Verdict { san: string; uci: string; isBest: boolean; winLoss: number; bestSan: string | null; bestUci: string | null; bestLine: string[]; solved: boolean }

/** Plays a list of training positions one by one and shows a summary at the end. */
export default function TrainRunner({ username, items, onFinished, onRestart, restartLabel = "Another round", model }: {
  username: string;
  model?: number; // Maia model rating used for the "% of players at your level" notes
  items: TrainItem[];
  onFinished?: (results: TrainResult[]) => void;
  onRestart?: () => void;
  restartLabel?: string;
}) {
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<TrainResult[]>([]);
  const top = useRef<HTMLDivElement>(null);
  const done = index >= items.length;

  const record = (r: TrainResult) => setResults((rs) => [...rs, r]);
  const next = () => {
    const n = index + 1;
    setIndex(n);
    if (n >= items.length) onFinished?.([...results]);
    top.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  if (!items.length) return null;
  return (
    <div ref={top} className="space-y-3">
      <div className="flex items-center gap-1.5">
        {items.map((it, i) => {
          const r = results[i];
          return (
            <div key={it.id + i} title={SOURCE_STYLE[it.source].label}
              className={`h-1.5 flex-1 rounded-full transition-colors ${r ? (r.solved ? "bg-emerald-400" : "bg-red-400") : i === index ? SOURCE_STYLE[it.source].dot : "bg-white/10"}`} />
          );
        })}
      </div>
      {done
        ? <Summary results={results} onRestart={onRestart} restartLabel={restartLabel} />
        : items[index].choices?.length
          ? <ChoicePuzzle key={items[index].id + index} username={username} item={items[index]} index={index} total={items.length} onResult={record} onNext={next} model={model} />
          : <Puzzle key={items[index].id + index} username={username} item={items[index]} index={index} total={items.length} onResult={record} onNext={next} model={model} />}
    </div>
  );
}

function Puzzle({ username, item, index, total, onResult, onNext, model }: {
  username: string; item: TrainItem; index: number; total: number; onResult: (r: TrainResult) => void; onNext: () => void; model?: number;
}) {
  const timed = item.timeLimit !== null;
  const limit = item.timeLimit ?? 0;
  const [running, setRunning] = useState(!timed); // timed positions wait for "Start the clock"
  const [started, setStarted] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [stopped, setStopped] = useState<number | null>(null);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [tries, setTries] = useState(0);
  const [checking, setChecking] = useState(false);
  const [showCct, setShowCct] = useState(false);
  const [firstSecs, setFirstSecs] = useState<number | null>(null);
  const [askLine, setAskLine] = useState<{ uci: string[]; plies: number } | null>(null); // a line from "Ask the coach"
  const finished = stopped !== null;
  // Positions from the player's reviewed games ("m:<gameId>:<ply>") can be discussed with the coach once answered.
  const moment = /^m:([A-Za-z0-9_-]+):(\d+)$/.exec(item.id);

  useEffect(() => {
    if (!timed || !running || finished) return;
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, [timed, running, finished]);

  const cct = useMemo(() => checksAndCaptures(item.fen), [item.fen]);
  const elapsed = running ? Math.max(0, ((stopped ?? now) - started) / 1000) : 0;
  const shownUci = finished && verdict ? (verdict.solved ? verdict.uci : verdict.bestUci) : null;
  const [view, setView] = useState<"answer" | "allowed">("answer");
  // The "why": the motif of the move shown, and of the reply the game move allowed, read off the board.
  const motif = useMemo(() => (shownUci ? safeMotif(item.fen, shownUci) : null), [item.fen, shownUci]);
  const allowed = useMemo(() => {
    if (!item.playedUci || !item.replyUci) return null;
    const after = playUci(item.fen, [item.playedUci]);
    const m = safeMotif(after.fen, item.replyUci);
    return m ? { motif: m, played: after } : null;
  }, [item.fen, item.playedUci, item.replyUci]);
  const showAllowed = finished && view === "allowed" && allowed && !askLine;
  const shown = askLine ? playUci(item.fen, askLine.uci.slice(0, askLine.plies))
    : showAllowed ? playUci(item.fen, [item.playedUci!, item.replyUci!])
      : shownUci ? playUci(item.fen, [shownUci]) : { fen: item.fen, last: null };
  const drawn = askLine ? null : showAllowed ? allowed!.motif : finished ? motif : null;
  const arrows: BoardArrow[] = [];
  if (showAllowed) {
    arrows.push({ from: item.playedUci!.slice(0, 2), to: item.playedUci!.slice(2, 4), color: "red" });
  } else if (shown.last && !askLine) arrows.push({ from: shown.last.from, to: shown.last.to, color: "green" });
  if (drawn?.line) arrows.push({ from: drawn.line[0], to: drawn.line[1], color: showAllowed ? "red" : "yellow" });

  const onMove = (from: string, to: string, promotion?: string) => {
    if (checking || finished || !running) return false;
    let san: string;
    try {
      san = new Chess(item.fen).move({ from, to, promotion }).san;
    } catch {
      return false;
    }
    playSound(soundForSan(san));
    const secs = (Date.now() - started) / 1000;
    const first = tries === 0;
    if (first) setFirstSecs(secs);
    setChecking(true);
    fetch("/api/train/judge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, id: item.id, fen: item.fen, uci: from + to + (promotion ?? ""), first, secs }),
    })
      .then((r) => r.json())
      .then((j) => {
        setChecking(false);
        if (j.error) return;
        const v: Verdict = { san: j.san, uci: j.uci, isBest: !!j.isBest, winLoss: j.winLoss, bestSan: j.bestSan, bestUci: j.bestUci, bestLine: j.bestLine ?? [], solved: !!j.solved };
        playSound(v.solved ? "good" : "bad");
        setVerdict(v);
        setTries((n) => n + 1);
        if (v.solved || !first) {
          setStopped(started + secs * 1000); // the clock stops when the move is played, not when Stockfish answers
          const s = first ? secs : firstSecs ?? secs;
          onResult({ item, solved: v.solved && first, secs: s, fast: v.solved && first && (!timed || s <= limit) });
        }
      })
      .catch(() => setChecking(false));
    return false; // the board follows props: the answer is played in once judged
  };

  const style = SOURCE_STYLE[item.source];
  const over = timed && elapsed > limit;
  return (
    <section className="panel relative overflow-hidden p-5 animate-[fadeUp_300ms_ease-out_both]">
      <div className="absolute -top-24 -left-16 w-80 h-80 rounded-full bg-violet-600/15 blur-3xl pointer-events-none" />
      <div className="relative grid lg:grid-cols-[minmax(280px,480px)_1fr] gap-6">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm text-zinc-300">{item.color === "w" ? "White" : "Black"} to move</span>
            {timed && (
              <span className={`font-mono text-2xl font-semibold tabular-nums ${finished ? (verdict?.solved && elapsed <= limit ? "text-emerald-300" : "text-zinc-300") : over ? "text-red-400" : "text-white"}`}>
                {elapsed.toFixed(1)}s
              </span>
            )}
          </div>
          {timed && (
            <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
              <div className={`h-full transition-[width] duration-100 ${over ? "bg-red-500" : "bg-gradient-to-r from-emerald-400 to-amber-400"}`} style={{ width: `${Math.min(100, (elapsed / limit) * 100)}%` }} />
            </div>
          )}
          <div className="relative">
            <Board fen={shown.fen} orientation={item.color === "b" ? "black" : "white"} lastMove={shown.last} arrows={arrows}
              tactics={drawn?.tactic ? [drawn.tactic] : []} highlights={drawn && !drawn.tactic ? drawn.squares.slice(-1) : []}
              onMove={running && !finished ? onMove : undefined} />
            {!running && (
              <div className="absolute inset-0 z-30 grid place-items-center rounded-lg bg-zinc-950/60 backdrop-blur-md">
                <button onClick={() => { setRunning(true); setStarted(Date.now()); setNow(Date.now()); }} className="btn-primary px-6 py-3 text-lg">▶ Start the clock</button>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-4 min-w-0">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs">
              <span className={`px-2 py-0.5 rounded-md border font-semibold ${style.cls}`}>{style.label}</span>
              <span className="text-zinc-500">{index + 1} of {total}</span>
              {item.puzzle && <span className="text-zinc-500">· seen {item.puzzle.attempts}×, {item.puzzle.streak ? `${item.puzzle.streak} in a row right` : "missed last time"}</span>}
            </div>
            <h2 className="font-display text-2xl font-semibold tracking-tight">{item.title}</h2>
            <p className="text-sm text-zinc-300">{item.context}</p>
            {timed && <p className="text-sm text-zinc-400">Find it in under <b className="text-zinc-200">{limit}s</b>, {item.timeNote ?? "your long-think line for this time control"}.</p>}
          </div>

          {!verdict && !checking && running && (
            <div className="space-y-1">
              <p className="text-sm text-zinc-400">Scan in order: <b className="text-zinc-200">checks</b>, <b className="text-zinc-200">captures</b>, <b className="text-zinc-200">threats</b>. Then play your move on the board.</p>
              <button onClick={() => setShowCct((v) => !v)} className="text-xs text-violet-300 hover:text-violet-200">{showCct ? "Hide" : "Stuck? Show"} every check and capture</button>
            </div>
          )}
          {checking && <p className="text-sm text-zinc-400 animate-pulse">Stockfish is checking…</p>}
          {verdict && (
            <div className={`rounded-xl p-4 border ${verdict.solved ? "bg-emerald-500/10 border-emerald-400/40" : "bg-red-500/10 border-red-400/40 animate-[shake_380ms_ease-in-out]"}`}>
              {verdict.solved
                ? <p className="text-emerald-100"><b>✓ {verdict.san}</b>{verdict.isBest ? " is Stockfish's move" : " works too"}{tries > 1 ? " (second try)" : ""}{timed ? `, in ${elapsed.toFixed(1)}s${elapsed <= limit ? "." : `. Aim for under ${limit}s.`}` : "."}</p>
                : finished
                  ? <p className="text-red-100"><b>{verdict.san}</b> gives up {verdict.winLoss}% win chance. The move was <b className="text-emerald-300">{verdict.bestSan}</b>.</p>
                  : <p className="text-red-100"><b>{verdict.san}</b> gives up {verdict.winLoss}% win chance. One more try.</p>}
            </div>
          )}

          {(showCct || finished) && (
            <div className="space-y-1.5 text-sm">
              <div><span className="text-zinc-500 mr-2">Checks:</span>{cct.checks.length ? cct.checks.map((c) => <Chip key={c} san={c} best={finished && c === verdict?.bestSan} />) : <span className="text-zinc-500">none</span>}</div>
              <div><span className="text-zinc-500 mr-2">Captures:</span>{cct.captures.length ? cct.captures.map((c) => <Chip key={c} san={c} best={finished && c === verdict?.bestSan} />) : <span className="text-zinc-500">none</span>}</div>
            </div>
          )}

          {finished && verdict && !askLine && (
            <WhyCard motif={motif} allowed={allowed?.motif ?? null} view={view} setView={setView}
              playedSan={allowed ? allowed.played.lastSan : null} sameMove={item.playedUci === shownUci} />
          )}
          {finished && <LevelNote item={item} model={model} />}
          {finished && verdict && (
            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-3 text-sm">
              {verdict.bestLine.length > 0 && <p className="text-zinc-300">Stockfish: <b className="font-mono">{verdict.bestLine.slice(0, 5).join(" ")}</b></p>}
              <div className="flex gap-2">
                <button onClick={onNext} autoFocus className="btn-primary px-4 py-1.5 text-sm">{index + 1 < total ? "Next position →" : "See how you did →"}</button>
                {item.gameHref && <Link href={item.gameHref} className="px-3 py-1.5 rounded-lg text-sm bg-white/5 border border-white/10 hover:bg-white/10">{item.source === "opening" ? "Open in the opening lab" : "Open the game"}</Link>}
              </div>
            </div>
          )}
          {finished && moment && (
            <AskCoach username={username} id={moment[1]} ply={Number(moment[2])} label="from your game" mover={item.color === "w" ? "White" : "Black"}
              shown={askLine ? { uci: askLine.uci[0], plies: askLine.plies } : null}
              onShowLine={(uci, plies) => setAskLine(plies ? { uci, plies } : null)} />
          )}
        </div>
      </div>
    </section>
  );
}

function safeMotif(fen: string, uci: string): Motif | null {
  try { return tacticMotif(fen, uci); } catch { return null; }
}
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * Why the answer works, named and drawn on the board: the tactic Stockfish's move is (fork, pin,
 * discovered attack...), and for a position from your games, what your game move allowed. Read off the
 * board by facts.ts; nothing here is the model's opinion.
 */
function WhyCard({ motif, allowed, view, setView, playedSan, sameMove }: {
  motif: Motif | null; allowed: Motif | null; view: "answer" | "allowed"; setView: (v: "answer" | "allowed") => void; playedSan: string | null; sameMove: boolean;
}) {
  if (!motif && !allowed) return null;
  const lesson = motif ? MOTIF_LESSON[motif.kind] : null;
  const al = allowed ? MOTIF_LESSON[allowed.kind] : null;
  return (
    <div className="rounded-xl border border-orange-400/30 bg-orange-500/[0.07] p-4 space-y-3 text-sm animate-[fadeUp_250ms_ease-out_both]">
      {allowed && !sameMove && (
        <div className="flex gap-1 text-xs" role="tablist">
          <button role="tab" aria-selected={view === "answer"} onClick={() => setView("answer")}
            className={`px-2.5 py-1 rounded-md border ${view === "answer" ? "bg-white/15 border-white/30" : "bg-white/5 border-white/10 hover:bg-white/10"}`}>The answer</button>
          <button role="tab" aria-selected={view === "allowed"} onClick={() => setView("allowed")}
            className={`px-2.5 py-1 rounded-md border ${view === "allowed" ? "bg-red-500/25 border-red-400/50" : "bg-white/5 border-white/10 hover:bg-white/10"}`}>What {playedSan ?? "your move"} allowed</button>
        </div>
      )}
      {view === "allowed" && allowed && al ? (
        <>
          <p className="text-zinc-100"><b>{al.icon} In the game, {playedSan} allowed a {al.name.toLowerCase()}.</b> {cap(allowed.text)}.</p>
          <p className="text-zinc-300"><span className="text-zinc-500">Habit:</span> before you let go of a piece, look at their checks, captures and threats after your move.</p>
        </>
      ) : lesson && motif ? (
        <>
          <p className="text-zinc-100"><b>{lesson.icon} Why it works: {lesson.name.toLowerCase()}.</b> {cap(motif.text)}.</p>
          <p className="text-zinc-300">{lesson.idea}</p>
          <p className="text-zinc-300"><span className="text-zinc-500">Habit:</span> {lesson.habit}</p>
        </>
      ) : (
        <p className="text-zinc-300">No single tactic here: the move improves the position. {allowed && "See what your game move allowed."}</p>
      )}
      <p className="text-[11px] text-zinc-500">Read off the board by the rules engine (source: rules).</p>
    </div>
  );
}

function Summary({ results, onRestart, restartLabel }: { results: TrainResult[]; onRestart?: () => void; restartLabel: string }) {
  const solved = results.filter((r) => r.solved).length;
  const timed = results.filter((r) => r.item.timeLimit !== null);
  const by = (["blindspot", "opening", "clock", "quiet"] as const).map((s) => ({ s, rs: results.filter((r) => r.item.source === s) })).filter((x) => x.rs.length);
  const missed = results.filter((r) => !r.solved);
  return (
    <section className="panel p-6 space-y-4 animate-[fadeUp_300ms_ease-out_both]">
      <div>
        <h2 className="font-display text-3xl font-semibold tracking-tight">{solved} of {results.length} on the first try</h2>
        <p className="text-sm text-zinc-400 mt-1">
          {timed.length > 0 && `${timed.filter((r) => r.fast).length} of ${timed.length} timed positions solved within the time limit. `}
          {missed.length ? `The ${missed.length} you missed come back tomorrow; the ones you got come back later and later.` : "Clean sweep. These come back in a few days to make sure they stick."}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {by.map(({ s, rs }) => (
          <div key={s} className={`px-4 py-3 rounded-xl border ${SOURCE_STYLE[s].cls}`}>
            <div className="font-display text-2xl font-semibold">{rs.filter((r) => r.solved).length}/{rs.length}</div>
            <div className="text-xs uppercase tracking-wider">{SOURCE_STYLE[s].label}</div>
          </div>
        ))}
      </div>
      {onRestart && <button onClick={onRestart} className="btn-primary px-5 py-2">{restartLabel}</button>}
    </section>
  );
}

function Chip({ san, best }: { san: string; best: boolean }) {
  return <span className={`inline-block font-mono text-xs px-1.5 py-0.5 rounded-md mr-1 mb-1 ${best ? "bg-emerald-500 text-zinc-950 font-bold" : "bg-white/5 text-zinc-300"}`}>{san}</span>;
}

/** "Pick a plan": a quiet position from the player's long thinks, with candidate moves and the idea behind each. */
function ChoicePuzzle({ username, item, index, total, onResult, onNext, model }: {
  username: string; item: TrainItem; index: number; total: number; onResult: (r: TrainResult) => void; onNext: () => void; model?: number;
}) {
  const choices = item.choices!;
  const limit = item.timeLimit ?? 15;
  const [running, setRunning] = useState(false);
  const [started, setStarted] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [picked, setPicked] = useState<{ choice: TrainChoice; secs: number } | null>(null);
  const [hover, setHover] = useState<TrainChoice | null>(null);

  useEffect(() => {
    if (!running || picked) return;
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, [running, picked]);

  const elapsed = running ? (picked ? picked.secs : Math.max(0, (now - started) / 1000)) : 0;
  const over = elapsed > limit;
  const best = [...choices].sort((a, b) => a.winLoss - b.winLoss)[0];
  const ok = (c: TrainChoice) => c.winLoss < 5;
  const shownChoice = picked ? (hover ?? picked.choice) : hover;
  const shown = picked ? playUci(item.fen, [picked.choice.uci]) : { fen: item.fen, last: null };
  const arrows: BoardArrow[] = shownChoice ? [{ from: shownChoice.uci.slice(0, 2), to: shownChoice.uci.slice(2, 4), color: picked ? (ok(shownChoice) ? "green" : "red") : "blue" }] : [];
  const fineCount = choices.filter(ok).length;

  const pick = (c: TrainChoice) => {
    if (picked || !running) return;
    const secs = Math.max(0, (now - started) / 1000); // the ticking clock state, accurate to 0.1s
    setPicked({ choice: c, secs });
    playSound(ok(c) ? "good" : "bad");
    onResult({ item, solved: ok(c), secs, fast: ok(c) && secs <= limit });
    fetch("/api/train/judge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, id: item.id, fen: item.fen, uci: c.uci, first: true, secs }),
    }).catch(() => {});
  };

  return (
    <section className="panel relative overflow-hidden p-5 animate-[fadeUp_300ms_ease-out_both]">
      <div className="absolute -top-24 -left-16 w-80 h-80 rounded-full bg-sky-600/15 blur-3xl pointer-events-none" />
      <div className="relative grid lg:grid-cols-[minmax(280px,480px)_1fr] gap-6">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm text-zinc-300">{item.color === "w" ? "White" : "Black"} to move</span>
            <span className={`font-mono text-2xl font-semibold tabular-nums ${picked ? (ok(picked.choice) && !over ? "text-emerald-300" : "text-zinc-300") : over ? "text-red-400" : "text-white"}`}>{elapsed.toFixed(1)}s</span>
          </div>
          <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
            <div className={`h-full transition-[width] duration-100 ${over ? "bg-red-500" : "bg-gradient-to-r from-sky-400 to-emerald-400"}`} style={{ width: `${Math.min(100, (elapsed / limit) * 100)}%` }} />
          </div>
          <div className="relative">
            <Board fen={shown.fen} orientation={item.color === "b" ? "black" : "white"} lastMove={shown.last} arrows={arrows} />
            {!running && (
              <div className="absolute inset-0 z-30 grid place-items-center rounded-lg bg-zinc-950/60 backdrop-blur-md">
                <button onClick={() => { setRunning(true); setStarted(Date.now()); setNow(Date.now()); }} className="btn-primary px-6 py-3 text-lg">▶ Start the clock</button>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-4 min-w-0">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs">
              <span className={`px-2 py-0.5 rounded-md border font-semibold ${SOURCE_STYLE.quiet.cls}`}>{SOURCE_STYLE.quiet.label}</span>
              <span className="text-zinc-500">{index + 1} of {total}</span>
              {item.puzzle && <span className="text-zinc-500">· seen {item.puzzle.attempts}×</span>}
            </div>
            <h2 className="font-display text-2xl font-semibold tracking-tight">{item.title}</h2>
            <p className="text-sm text-zinc-300">{item.context}</p>
            {!picked && <p className="text-sm text-zinc-400">Decide in under <b className="text-zinc-200">{limit}s</b>. Ask: what is my worst piece, and what does my opponent want? Hover a move to see it on the board.</p>}
          </div>

          <div className="grid gap-2">
            {choices.map((c) => {
              const mine = picked?.choice.uci === c.uci;
              const played = item.playedUci === c.uci;
              const tone = !picked ? "bg-white/[0.03] border-white/10 hover:border-sky-400/50 hover:bg-sky-500/10"
                : ok(c) ? "bg-emerald-500/10 border-emerald-400/40" : "bg-red-500/[0.07] border-red-400/30";
              return (
                <button key={c.uci} onClick={() => pick(c)} onMouseEnter={() => setHover(c)} onMouseLeave={() => setHover(null)} disabled={!running || !!picked}
                  className={`text-left rounded-xl border px-4 py-3 transition-colors ${tone} ${mine ? "ring-2 ring-white/40" : ""} disabled:cursor-default`}>
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-mono font-semibold text-white">{c.san}</span>
                    {picked && (
                      <span className={`text-xs tabular-nums ${ok(c) ? "text-emerald-300" : "text-red-300"}`}>
                        {c.uci === best.uci ? "best" : c.winLoss < 1 ? "as good" : `−${c.winLoss}%`}{ok(c) ? " ✓" : ""}
                      </span>
                    )}
                  </div>
                  {c.idea && <div className="text-sm text-zinc-400 mt-0.5">{c.idea}</div>}
                  {picked && (mine || played) && (
                    <div className="text-[11px] uppercase tracking-wider text-zinc-500 mt-1">{[mine && "your pick", played && "what you played in the game"].filter(Boolean).join(" · ")}</div>
                  )}
                </button>
              );
            })}
          </div>

          {picked && <LevelNote item={item} model={model} />}
          {picked && (
            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-3 text-sm">
              <p className={ok(picked.choice) ? "text-emerald-100" : "text-red-100"}>
                {ok(picked.choice)
                  ? <><b>✓ {picked.choice.san}</b> keeps the position{picked.secs <= limit ? `, decided in ${picked.secs.toFixed(1)}s.` : `. It took ${picked.secs.toFixed(1)}s: aim for under ${limit}s.`}</>
                  : <><b>{picked.choice.san}</b> gives up {picked.choice.winLoss}% win chance. Stockfish&apos;s choice was <b className="text-emerald-300">{best.san}</b>: {best.idea}.</>}
              </p>
              <p className="text-zinc-400">
                {fineCount >= 2
                  ? `${fineCount} of these moves were fine. In quiet positions you rarely need the one perfect move: rule out the ones that lose something, then play.`
                  : "Only one move held here: the others each gave something away. Look for what the bad moves allow before you spend time comparing good ones."}
              </p>
              <div className="flex gap-2">
                <button onClick={onNext} autoFocus className="btn-primary px-4 py-1.5 text-sm">{index + 1 < total ? "Next position →" : "See how you did →"}</button>
                {item.gameHref && <Link href={item.gameHref} className="px-3 py-1.5 rounded-lg text-sm bg-white/5 border border-white/10 hover:bg-white/10">Open the game</Link>}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

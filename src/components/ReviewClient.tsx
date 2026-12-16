"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import Board, { type BoardArrow } from "./Board";
import EvalBar from "./EvalBar";
import EvalGraph from "./EvalGraph";
import TimeChart from "./TimeChart";
import type { Explanation, Game, GameAnalysis } from "@/lib/types";
import { CLASS_STYLE, TAG_LABEL, evalLabel, fmtClock, playUci, readNdjson, whiteWin } from "@/lib/ui";

interface LineView {
  label: "played" | "best" | "alternative";
  san: string[];
  uci: string[];
  evalCp: number | null;
  mate: number | null;
  notes: string[];
}

interface Demo {
  line: LineView["label"];
  plies: number; // how many moves of the line are on the board
  arrows: BoardArrow[];
  highlights: string[];
  caption: string | null;
  step: number | null; // index into explanation.demo, if driven by the walkthrough
}

const LINE_TITLE: Record<LineView["label"], string> = { played: "What you played", best: "Engine's best", alternative: "Also good" };

export default function ReviewClient({ username, id }: { username: string; id: string }) {
  const [game, setGame] = useState<Game | null>(null);
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [idx, setIdx] = useState(0); // position index: 0 = start, k = after ply k
  const [moment, setMoment] = useState<number | null>(null); // ply being coached
  const [expl, setExpl] = useState<Explanation | null>(null);
  const [lines, setLines] = useState<LineView[]>([]);
  const [aiError, setAiError] = useState<string | null>(null);
  const [explaining, setExplaining] = useState(false);
  const [useAI, setUseAI] = useState(true);
  const [demo, setDemo] = useState<Demo | null>(null);
  const animRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const orientation = game?.userColor === "b" ? "black" : "white";
  const n = game?.plies.length ?? 0;

  const stopAnim = () => {
    if (animRef.current) clearInterval(animRef.current);
    animRef.current = null;
  };

  // ---- coach a move ----
  const coach = async (ply: number, ai = useAI) => {
    stopAnim();
    setMoment(ply);
    setIdx(ply - 1);
    setDemo(null);
    setExpl(null);
    setExplaining(true);
    setAiError(null);
    try {
      const res = await fetch("/api/explain", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, id, ply, ai }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setExpl(data.explanation);
      setLines(data.lines);
      setAiError(data.aiError);
    } catch (e) {
      setAiError(e instanceof Error ? e.message : String(e));
    } finally {
      setExplaining(false);
    }
  };

  // Show the analysis and open the most costly mistake first.
  const receiveAnalysis = (a: GameAnalysis) => {
    setAnalysis(a);
    if (a.keyMoments.length) coach(a.keyMoments[0]);
  };

  const runAnalysis = async (force = false) => {
    setProgress({ done: 0, total: 1 });
    const res = await fetch("/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, id, force }) });
    await readNdjson(res, (m) => {
      if (m.type === "progress") setProgress({ done: m.done as number, total: m.total as number });
      if (m.type === "done") receiveAnalysis(m.analysis as GameAnalysis);
      if (m.type === "error") setError(m.message as string);
    });
    setProgress(null);
  };

  // ---- load game + analysis ----
  useEffect(() => {
    let alive = true;
    fetch(`/api/game?username=${encodeURIComponent(username)}&id=${encodeURIComponent(id)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!alive) return;
        if (!res.ok) return setError(data.error ?? "Could not load game");
        setGame(data.game);
        if (data.analysis) receiveAnalysis(data.analysis);
        else runAnalysis();
      });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username, id]);

  // ---- demo playback ----
  const playLine = (d: Omit<Demo, "plies">, target: number, animate = true) => {
    stopAnim();
    if (!animate || target === 0) return setDemo({ ...d, plies: target });
    let k = 0;
    setDemo({ ...d, plies: 0 });
    animRef.current = setInterval(() => {
      k++;
      setDemo((cur) => (cur ? { ...cur, plies: k } : cur));
      if (k >= target) stopAnim();
    }, 700);
  };

  const runStep = (i: number) => {
    if (!expl) return;
    const s = expl.demo[i];
    if (!s) return;
    // Continue from where the previous step left off when it's the same line.
    const from = demo && demo.line === s.line && demo.plies <= s.plies ? demo.plies : 0;
    if (s.plies === 0 || from === s.plies) {
      stopAnim();
      return setDemo({ line: s.line, plies: s.plies, arrows: s.arrows, highlights: s.highlight, caption: s.caption, step: i });
    }
    stopAnim();
    let k = from;
    setDemo({ line: s.line, plies: k, arrows: [], highlights: [], caption: s.caption, step: i });
    animRef.current = setInterval(() => {
      k++;
      const done = k >= s.plies;
      // Arrows appear once the moves have played out, so they match the board.
      setDemo((cur) => (cur && cur.step === i ? { ...cur, plies: k, ...(done ? { arrows: s.arrows, highlights: s.highlight } : {}) } : cur));
      if (done) stopAnim();
    }, 700);
  };

  useEffect(() => stopAnim, []);

  // ---- keyboard ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") { stopAnim(); setDemo(null); setIdx((i) => Math.max(0, i - 1)); }
      if (e.key === "ArrowRight") { stopAnim(); setDemo(null); setIdx((i) => Math.min(n, i + 1)); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [n]);

  // ---- what the board shows ----
  const view = useMemo(() => {
    if (!game) return null;
    if (demo && moment) {
      const line = lines.find((l) => l.label === demo.line);
      const root = game.plies[moment - 1].fenBefore;
      const { fen, last } = playUci(root, line?.uci.slice(0, demo.plies) ?? []);
      return { fen, last, arrows: demo.arrows, highlights: demo.highlights, demo: true };
    }
    const fen = idx === 0 ? game.plies[0]?.fenBefore ?? "start" : game.plies[idx - 1].fenAfter;
    const p = idx > 0 ? game.plies[idx - 1] : null;
    const arrows: BoardArrow[] = [];
    // At a coached moment, show the move played (red) vs. the engine's choice (green).
    const a = analysis?.plies[idx];
    if (a && moment === idx + 1 && !a.isBest) {
      arrows.push({ from: a.uci.slice(0, 2), to: a.uci.slice(2, 4), color: "red" });
      arrows.push({ from: a.bestUci.slice(0, 2), to: a.bestUci.slice(2, 4), color: "green" });
    }
    return { fen, last: p ? { from: p.uci.slice(0, 2), to: p.uci.slice(2, 4) } : null, arrows, highlights: [] as string[], demo: false };
  }, [game, idx, demo, moment, lines, analysis]);

  const currentEval = analysis ? (idx === 0 ? analysis.plies[0]?.evalBefore : analysis.plies[idx - 1]?.evalAfter) : undefined;

  if (error) return <div className="p-8 text-red-400">{error}</div>;
  if (!game || !view) return <div className="p-8 text-zinc-400">Loading game…</div>;

  const me = game.userColor === "b" ? game.black : game.white;
  const opp = game.userColor === "b" ? game.white : game.black;
  const mineMoments = analysis?.keyMoments ?? [];
  const a = moment ? analysis?.plies[moment - 1] : null;
  const movePly = moment ? game.plies[moment - 1] : null;

  return (
    <div className="max-w-[1400px] mx-auto p-4 grid gap-4 lg:grid-cols-[minmax(320px,640px)_1fr]">
      {/* ---------- left: board ---------- */}
      <div className="space-y-3">
        <div className="flex items-center justify-between text-sm">
          <Link href={`/player/${username}`} className="text-sky-400 hover:underline">← {username}</Link>
          <span className="text-zinc-400 truncate ml-2">{game.opening} · {game.timeControl}</span>
        </div>
        <PlayerRow name={opp.username} rating={opp.rating} clock={clockAt(game, idx, game.userColor === "b" ? "w" : "b")} />
        <div className="flex gap-2">
          <EvalBar whitePct={whiteWin(currentEval)} label={evalLabel(currentEval)} orientation={orientation} />
          <div className="flex-1 relative">
            <Board fen={view.fen} orientation={orientation} arrows={view.arrows} highlights={view.highlights} lastMove={view.last}
              lastMoveColor={view.demo ? "rgba(56, 189, 248, 0.45)" : undefined} />
            {view.demo && (
              <div className="absolute top-2 left-2 right-2 flex justify-between items-center bg-sky-950/90 text-sky-100 text-xs rounded px-2 py-1">
                <span>Exploring: {LINE_TITLE[demo!.line]} · {demo!.plies === 0 ? "start position" : `move ${demo!.plies}/${lines.find((l) => l.label === demo!.line)?.san.length}`}</span>
                <button className="underline" onClick={() => { stopAnim(); setDemo(null); }}>back to game</button>
              </div>
            )}
          </div>
        </div>
        <PlayerRow name={me.username} rating={me.rating} clock={clockAt(game, idx, game.userColor ?? "w")} you />
        <div className="flex gap-2 justify-center">
          {[["⏮", 0], ["◀", idx - 1], ["▶", idx + 1], ["⏭", n]].map(([label, target]) => (
            <button key={label as string} className="px-4 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700"
              onClick={() => { stopAnim(); setDemo(null); setIdx(Math.max(0, Math.min(n, target as number))); }}>{label}</button>
          ))}
        </div>
        {analysis && <EvalGraph plies={analysis.plies} current={idx} onSelect={(i) => { setDemo(null); setIdx(i); }} focus={game.userColor} />}
        {progress && (
          <div className="text-sm text-zinc-300">
            Stockfish is analyzing… {progress.done}/{progress.total} positions
            <div className="h-1.5 bg-zinc-800 rounded mt-1"><div className="h-full bg-sky-500 rounded" style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
          </div>
        )}
        {game.userColor && (
          <div>
            <h3 className="text-xs uppercase tracking-wide text-zinc-500 mb-1">Your time per move</h3>
            <TimeChart plies={game.plies} analysis={analysis?.plies ?? null} color={game.userColor} onSelect={(p) => coach(p)} />
          </div>
        )}
      </div>

      {/* ---------- right: coach ---------- */}
      <div className="space-y-4 min-w-0">
        {analysis && (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="text-zinc-400">Accuracy</span>
            <span className="px-2 py-0.5 rounded bg-zinc-100 text-zinc-900 font-semibold">White {analysis.accuracy.w}</span>
            <span className="px-2 py-0.5 rounded bg-zinc-700 font-semibold">Black {analysis.accuracy.b}</span>
            <label className="ml-auto flex items-center gap-2 text-zinc-400">
              <input type="checkbox" checked={useAI} onChange={(e) => { setUseAI(e.target.checked); if (moment) coach(moment, e.target.checked); }} /> AI coach
            </label>
          </div>
        )}

        {analysis && (
          <section>
            <h2 className="text-xs uppercase tracking-wide text-zinc-500 mb-2">Your key moments ({mineMoments.length})</h2>
            {mineMoments.length === 0 && <p className="text-sm text-zinc-400">No inaccuracies or worse. Clean game!</p>}
            <div className="flex flex-wrap gap-2">
              {mineMoments.map((p) => {
                const pa = analysis.plies[p - 1];
                const gp = game.plies[p - 1];
                const st = CLASS_STYLE[pa.classification];
                return (
                  <button key={p} onClick={() => coach(p)}
                    className={`px-2.5 py-1 rounded text-sm border ${moment === p ? "bg-zinc-700 border-zinc-500" : "bg-zinc-900 border-zinc-800 hover:border-zinc-600"}`}>
                    <span style={{ color: st.color }} className="font-bold mr-1">{st.symbol}</span>
                    {gp.moveNumber}{gp.color === "w" ? "." : "…"} {gp.san}
                    <span className="text-zinc-500 ml-1">−{Math.round(pa.winLoss)}%</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {moment && a && movePly && (
          <section className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 space-y-4">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="text-lg font-semibold">
                {movePly.moveNumber}{movePly.color === "w" ? "." : "…"} {movePly.san}
                <span className="ml-2 text-sm" style={{ color: CLASS_STYLE[a.classification].color }}>{CLASS_STYLE[a.classification].label}</span>
              </h2>
              {!a.isBest && <span className="text-sm text-zinc-400">Best was <b className="text-emerald-400">{a.bestSan}</b></span>}
              <span className="text-sm text-zinc-500">win chance −{a.winLoss}% · {movePly.timeSpent ?? "?"}s spent</span>
            </div>

            {explaining && <p className="text-sm text-zinc-400 animate-pulse">{useAI ? "Your coach is looking at the position…" : "Building explanation…"}</p>}

            {expl && (
              <>
                <p className="text-base font-medium text-zinc-100">{expl.headline}</p>
                <Field title="What went wrong" text={expl.whatWentWrong} />
                <Field title={`Why ${a.bestSan} is better`} text={expl.whyBestIsBetter} />
                <Field title="The idea" text={expl.theIdea} />
                <Field title="Take this with you" text={expl.lesson} accent />
                {expl.personalNote && <Field title="Your pattern" text={expl.personalNote} personal />}

                {expl.demo.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs uppercase tracking-wide text-zinc-500">Walk me through it</h3>
                    <div className="flex flex-wrap gap-2">
                      {expl.demo.map((s, i) => (
                        <button key={i} onClick={() => runStep(i)}
                          className={`px-3 py-1 rounded text-sm ${demo?.step === i ? "bg-sky-600" : "bg-zinc-800 hover:bg-zinc-700"}`}>
                          {i + 1}. {s.line === "played" ? (s.plies <= 1 ? "Your move" : "What happens") : s.plies === 0 ? "The better move" : "Why it works"}
                        </button>
                      ))}
                    </div>
                    {demo?.caption && <p className="text-sm text-sky-100 bg-sky-950/60 rounded p-2">{demo.caption}</p>}
                  </div>
                )}

                <div className="grid sm:grid-cols-2 gap-3">
                  {lines.map((l) => (
                    <div key={l.label} className={`rounded border p-3 text-sm ${l.label === "played" ? "border-red-900/70" : "border-emerald-900/70"}`}>
                      <div className="flex justify-between mb-1">
                        <span className="font-semibold">{LINE_TITLE[l.label]}</span>
                        <span className="text-zinc-400">{l.mate !== null ? `M${Math.abs(l.mate)}${l.mate > 0 ? "" : " against"}` : l.evalCp !== null ? `${l.evalCp > 0 ? "+" : ""}${(l.evalCp / 100).toFixed(1)}` : ""}</span>
                      </div>
                      <div className="flex flex-wrap gap-1 mb-2">
                        {l.san.map((m, i) => (
                          <button key={i} onClick={() => playLine({ line: l.label, arrows: [], highlights: [], caption: null, step: null }, i + 1, false)}
                            className={`px-1.5 rounded ${demo?.line === l.label && demo.plies === i + 1 ? "bg-sky-700" : "bg-zinc-800 hover:bg-zinc-700"}`}>{m}</button>
                        ))}
                      </div>
                      <ul className="text-xs text-zinc-400 space-y-0.5 list-disc pl-4">
                        {l.notes.filter((x) => !/captures|gives check/.test(x)).map((x, i) => <li key={i}>{x}</li>)}
                      </ul>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {expl.tags.map((t) => <span key={t} className="text-xs px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300">{TAG_LABEL[t] ?? t}</span>)}
                </div>

                <p className="text-xs text-zinc-500">
                  {expl.source !== "rules"
                    ? `Explained by ${expl.source === "gemini" ? "Gemini" : expl.source === "ollama" ? "a local model on your Mac" : "Claude"} (${expl.model ?? "AI"}). Moves and evaluations come from Stockfish; position facts are computed by code.`
                    : "Rules-based explanation (no AI), built only from Stockfish lines and computed facts."}
                  {aiError && useAI && <span className="block text-amber-400/80 mt-1">AI coach unavailable: {aiError}</span>}
                </p>
                {expl.unverifiedMoves.length > 0 && (
                  <p className="text-xs text-amber-400">⚠ The explanation mentions {expl.unverifiedMoves.join(", ")}, which do not appear in the engine lines. Treat those parts with caution.</p>
                )}
              </>
            )}
          </section>
        )}

        {analysis && <MoveList game={game} analysis={analysis} idx={idx} onPick={(p) => { setDemo(null); setIdx(p); }} onCoach={(p) => coach(p)} />}
        {analysis && (
          <button className="text-xs text-zinc-500 underline" onClick={() => runAnalysis(true)}>Re-run engine analysis</button>
        )}
      </div>
    </div>
  );
}

function clockAt(game: Game, idx: number, color: "w" | "b"): number | null {
  for (let i = idx - 1; i >= 0; i--) if (game.plies[i].color === color) return game.plies[i].clockAfter;
  return null;
}

function PlayerRow({ name, rating, clock, you }: { name: string; rating: number; clock: number | null; you?: boolean }) {
  return (
    <div className="flex justify-between items-center text-sm">
      <span className={you ? "font-semibold" : ""}>{name} <span className="text-zinc-500">({rating})</span>{you && <span className="ml-1 text-xs text-sky-400">you</span>}</span>
      {clock !== null && <span className="font-mono bg-zinc-800 px-2 rounded">{fmtClock(clock)}</span>}
    </div>
  );
}

function Field({ title, text, accent, personal }: { title: string; text: string; accent?: boolean; personal?: boolean }) {
  return (
    <div className={accent ? "border-l-2 border-emerald-500 pl-3" : personal ? "border-l-2 border-violet-500 pl-3" : ""}>
      <h3 className="text-xs uppercase tracking-wide text-zinc-500">{title}</h3>
      <p className="text-sm text-zinc-200 leading-relaxed">{text}</p>
    </div>
  );
}

function MoveList({ game, analysis, idx, onPick, onCoach }: { game: Game; analysis: GameAnalysis; idx: number; onPick: (ply: number) => void; onCoach: (ply: number) => void }) {
  const rows = [];
  for (let i = 0; i < game.plies.length; i += 2) rows.push([game.plies[i], game.plies[i + 1]]);
  return (
    <section>
      <h2 className="text-xs uppercase tracking-wide text-zinc-500 mb-2">Moves</h2>
      <div className="grid grid-cols-[2.5rem_1fr_1fr] text-sm max-h-72 overflow-y-auto rounded border border-zinc-800">
        {rows.map(([w, b]) => (
          <div key={w.ply} className="contents">
            <span className="text-zinc-500 px-2 py-0.5">{w.moveNumber}.</span>
            {[w, b].map((p) => {
              if (!p) return <span key="empty" />;
              const a = analysis.plies[p.ply - 1];
              const st = CLASS_STYLE[a.classification];
              const bad = ["inaccuracy", "mistake", "blunder"].includes(a.classification);
              return (
                <button key={p.ply} onClick={() => (bad && p.color === game.userColor ? onCoach(p.ply) : onPick(p.ply))}
                  className={`text-left px-2 py-0.5 hover:bg-zinc-800 ${idx === p.ply ? "bg-zinc-700" : ""}`}>
                  {p.san}
                  {bad || a.classification === "best" ? <span className="ml-1 text-xs font-bold" style={{ color: st.color }}>{st.symbol}</span> : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

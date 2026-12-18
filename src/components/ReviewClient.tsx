"use client";
import { BACKFILL_DEPTH } from "@/lib/backfillPlan";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import AskCoach from "./AskCoach";
import Board, { type BoardArrow, type BoardBadge } from "./Board";
import EvalBar from "./EvalBar";
import EvalGraph from "./EvalGraph";
import TimeChart from "./TimeChart";
import type { Classification, Explanation, Game, GameAnalysis } from "@/lib/types";
import { CLASS_STYLE, TAG_LABEL, evalLabel, fmtClock, playUci, readNdjson, tacticsShown, whiteWin, type PuzzleInfo } from "@/lib/ui";
import { isMuted, playSound, setMuted, soundForSan } from "@/lib/sound";
import type { RepertoireHit } from "@/lib/openings";
import { findChances } from "@/lib/chances";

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

interface TryResult {
  puzzle: PuzzleInfo | null;
  san: string;
  uci: string;
  isBest: boolean;
  isPlayed: boolean;
  winLoss: number;
  classification: Classification;
  reply: { san: string | null; uci: string | null } | null;
}

interface Quiz {
  status: "asking" | "checking" | "tried" | "done";
  tries: number;
  attempt: TryResult | null;
  solved: boolean;
  showReply: boolean; // after a miss, the opponent's answer is played on the board
}

const LINE_TITLE: Record<LineView["label"], string> = { played: "What you played", best: "Engine's best", alternative: "Also good" };
const STEP_MS = 850;
const END_REASON: Record<string, string> = {
  checkmated: "by checkmate", resigned: "by resignation", timeout: "on time", abandoned: "by abandonment",
  stalemate: "by stalemate", repetition: "by repetition", agreed: "by agreement", insufficient: "by insufficient material",
  timevsinsufficient: "timeout vs insufficient material", "50move": "by the 50-move rule",
};

const MOMENTS_SHOWN = 5; // key moments shown before "+N smaller"

function readPref(key: string, fallback: boolean) {
  if (typeof window === "undefined") return fallback;
  const v = window.localStorage.getItem(key);
  return v === null ? fallback : v === "1";
}

export default function ReviewClient({ username, id }: { username: string; id: string }) {
  const params = useSearchParams();
  const startPly = Number(params.get("ply")) || null; // open a specific moment (from the trainer)
  const training = params.get("train") === "1";
  const router = useRouter();
  const [game, setGame] = useState<Game | null>(null);
  // Progressive disclosure: the takeaway first, the rest a click away.
  const [moreFor, setMoreFor] = useState<number | null>(null); // the moment whose full explanation is open
  const [showLines, setShowLines] = useState(false);
  const [allMoments, setAllMoments] = useState(false);
  const [allChances, setAllChances] = useState(false);
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(null);
  const [hits, setHits] = useState<RepertoireHit[]>([]);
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
  // A line from "Ask the coach" shown on the board; only while the board stays on the position it was asked at.
  const [preview, setPreview] = useState<{ at: number; uci: string[]; plies: number } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [quizFirst, setQuizFirst] = useState(() => readPref("blindspot-quiz-first", true));
  const [muted, setMutedState] = useState(() => isMuted());
  const animRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const seqRef = useRef<ReturnType<typeof setTimeout> | null>(null); // walkthrough autoplay
  const [touring, setTouring] = useState(false);
  const [autoplay, setAutoplay] = useState(false);
  const gameTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const coachRef = useRef<HTMLDivElement>(null);

  const orientation = game?.userColor === "b" ? "black" : "white";
  const n = game?.plies.length ?? 0;

  /** Stop only the line animation (a step finishing must not cancel the walkthrough tour). */
  const stopLine = () => {
    if (animRef.current) clearInterval(animRef.current);
    animRef.current = null;
    setPlaying(false);
  };
  /** Stop every kind of playback. */
  const stopAnim = () => {
    stopLine();
    if (seqRef.current) clearTimeout(seqRef.current);
    seqRef.current = null;
    if (gameTimer.current) clearInterval(gameTimer.current);
    gameTimer.current = null;
    setPlaying(false);
    setTouring(false);
    setAutoplay(false);
  };

  // ---- coach a move ----
  const coach = async (ply: number, ai = useAI, withQuiz = quizFirst) => {
    stopAnim();
    setMoment(ply);
    setIdx(ply - 1);
    setDemo(null);
    setExpl(null);
    setExplaining(true);
    setAiError(null);
    setQuiz(withQuiz ? { status: "asking", tries: 0, attempt: null, solved: false, showReply: false } : null);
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
    if (startPly && startPly >= 1 && startPly <= a.plies.length) coach(startPly);
    else if (a.keyMoments.length) coach(a.keyMoments[0]);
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
    // Did this game run into one of the player's known opening habits?
    fetch(`/api/openings/hits?username=${encodeURIComponent(username)}&id=${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((h) => { if (alive) setHits(Array.isArray(h) ? h : []); })
      .catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username, id]);

  // ---- "your move first" ----
  const tryMove = (from: string, to: string, promotion?: string) => {
    if (!moment || !quiz || quiz.status !== "asking") return false;
    const uci = from + to + (promotion ?? "");
    setQuiz({ ...quiz, status: "checking" });
    fetch("/api/try", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, id, ply: moment, uci, first: quiz.tries === 0 }) })
      .then((r) => r.json())
      .then((res: TryResult & { error?: string }) => {
        if (res.error) return setQuiz((q) => (q ? { ...q, status: "asking" } : q));
        playSound(soundForSan(res.san));
        const solved = res.isBest || res.winLoss < 5;
        setTimeout(() => playSound(solved ? "good" : "bad"), 380);
        setQuiz((q) => (q ? { ...q, status: "tried", tries: q.tries + 1, attempt: res, solved, showReply: false } : q));
        // Then let the opponent answer on the board, so the punishment is visible.
        if (!solved && res.reply?.uci) {
          setTimeout(() => {
            setQuiz((q) => (q && q.attempt?.uci === res.uci && q.status === "tried" ? { ...q, showReply: true } : q));
            if (res.reply?.san) playSound(soundForSan(res.reply.san));
          }, 1100);
        }
      })
      .catch(() => setQuiz((q) => (q ? { ...q, status: "asking" } : q)));
    return true;
  };
  const retry = () => setQuiz((q) => (q ? { ...q, status: "asking", attempt: null, showReply: false } : q));
  const reveal = () => {
    setQuiz((q) => (q ? { ...q, status: "done" } : q));
    setTimeout(() => coachRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
  };
  const quizActive = !!quiz && quiz.status !== "done";

  /** Trainer mode: go straight to the next puzzle that is due. */
  const nextPuzzle = async () => {
    const exclude = moment ? `&exclude=${encodeURIComponent(`${id}:${moment}`)}` : "";
    const next = await fetch(`/api/moments?username=${encodeURIComponent(username)}&view=next${exclude}`).then((r) => r.json()).catch(() => null);
    if (next) router.push(`/review/${username}/${next.gameId}?ply=${next.ply}&train=1`);
    else router.push(`/player/${username}`);
  };

  // ---- demo playback ----
  const lineOf = (label: LineView["label"] | undefined) => lines.find((l) => l.label === label);

  const animateTo = (base: Omit<Demo, "plies">, from: number, target: number, final?: Pick<Demo, "arrows" | "highlights">) => {
    stopLine();
    if (from >= target) return setDemo({ ...base, plies: target, ...(final ?? {}) });
    let k = from;
    setDemo({ ...base, plies: k, arrows: [], highlights: [] });
    setPlaying(true);
    animRef.current = setInterval(() => {
      k++;
      const done = k >= target;
      // Arrows appear once the moves have played out, so they match the board.
      setDemo((cur) => (cur ? { ...cur, plies: k, ...(done && final ? final : {}) } : cur));
      if (done) stopLine();
    }, STEP_MS);
  };

  const runStep = (i: number, cur: Demo | null = demo): number => {
    if (!expl) return 0;
    const s = expl.demo[i];
    if (!s) return 0;
    // Continue from where the previous step left off when it's the same line.
    const from = cur && cur.line === s.line && cur.plies <= s.plies ? cur.plies : 0;
    animateTo({ line: s.line, arrows: [], highlights: [], caption: s.caption, step: i }, from, s.plies, { arrows: s.arrows, highlights: s.highlight });
    return Math.max(0, s.plies - from) * STEP_MS;
  };

  /** Play every walkthrough step in order, pausing on each so the caption can be read. */
  const tour = () => {
    if (!expl?.demo.length) return;
    stopAnim();
    setTouring(true);
    let cur: Demo | null = null;
    const go = (i: number) => {
      const st = expl.demo[i];
      if (!st) { seqRef.current = null; setTouring(false); return; }
      const ms = runStep(i, cur);
      cur = { line: st.line, plies: st.plies, arrows: [], highlights: [], caption: null, step: i };
      const read = Math.min(6000, 1800 + st.caption.length * 35);
      seqRef.current = setTimeout(() => go(i + 1), ms + read);
    };
    go(0);
  };

  /** Step through the game itself, one move a second, with sound. */
  const toggleAutoplay = () => {
    if (autoplay) return stopAnim();
    stopAnim();
    setDemo(null);
    setQuiz((q) => (q && q.status !== "done" ? { ...q, status: "done" } : q));
    let i = idx >= n ? 0 : idx;
    setIdx(i);
    setAutoplay(true);
    gameTimer.current = setInterval(() => {
      i++;
      setIdx(i);
      if (i >= n) stopAnim();
    }, 1000);
  };

  const scrubTo = (plies: number, line = demo?.line) => {
    if (!line) return;
    stopAnim();
    setDemo({ line, plies, arrows: [], highlights: [], caption: null, step: null });
  };

  const togglePlay = () => {
    if (!demo) return;
    if (playing) return stopAnim();
    const len = lineOf(demo.line)?.uci.length ?? 0;
    const start = demo.plies >= len ? 0 : demo.plies;
    animateTo({ ...demo, caption: demo.caption, step: null }, start, len);
  };

  useEffect(() => () => { if (animRef.current) clearInterval(animRef.current); }, []);

  // ---- keyboard ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement && e.target.type !== "range") return;
      const len = demo ? lines.find((l) => l.label === demo.line)?.uci.length ?? 0 : 0;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (demo) scrubTo(Math.max(0, demo.plies - 1));
        else { stopAnim(); setIdx((i) => Math.max(0, i - 1)); }
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        if (demo) scrubTo(Math.min(len, demo.plies + 1));
        else { stopAnim(); setIdx((i) => Math.min(n, i + 1)); }
      }
      if (e.key === "Escape" && demo) { stopAnim(); setDemo(null); }
      if (e.key === " " && demo) { e.preventDefault(); togglePlay(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---- what the board shows ----
  const view = useMemo(() => {
    if (!game) return null;
    if (quizActive && moment) {
      const root = game.plies[moment - 1].fenBefore;
      if (quiz?.attempt) {
        const reply = quiz.attempt.reply?.uci;
        if (quiz.showReply && reply) {
          const { fen, last, lastSan } = playUci(root, [quiz.attempt.uci, reply]);
          return { fen, last, lastSan, arrows: [] as BoardArrow[], highlights: [] as string[], mode: "quiz" as const, badge: null };
        }
        const { fen, last, lastSan } = playUci(root, [quiz.attempt.uci]);
        const arrows: BoardArrow[] = !quiz.solved && reply ? [{ from: reply.slice(0, 2), to: reply.slice(2, 4), color: "red" }] : [];
        const st = CLASS_STYLE[quiz.attempt.classification];
        return { fen, last, lastSan, arrows, highlights: [] as string[], mode: "quiz" as const,
          badge: last ? { square: last.to, symbol: st.symbol, color: st.color } : null };
      }
      const prev = moment > 1 ? game.plies[moment - 2] : null;
      return { fen: root, last: prev ? { from: prev.uci.slice(0, 2), to: prev.uci.slice(2, 4) } : null, lastSan: null,
        arrows: [] as BoardArrow[], highlights: [] as string[], mode: "quiz" as const, badge: null };
    }
    if (preview && preview.at === idx && !demo && idx < game.plies.length) {
      const { fen, last, lastSan } = playUci(game.plies[idx].fenBefore, preview.uci.slice(0, preview.plies));
      return { fen, last, lastSan, arrows: [] as BoardArrow[], highlights: [] as string[], mode: "demo" as const, badge: null };
    }
    if (demo && moment) {
      const line = lines.find((l) => l.label === demo.line);
      const root = game.plies[moment - 1].fenBefore;
      const { fen, last, lastSan } = playUci(root, line?.uci.slice(0, demo.plies) ?? []);
      return { fen, last, lastSan, arrows: demo.arrows, highlights: demo.highlights, mode: "demo" as const, badge: null };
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
    const pa = idx > 0 ? analysis?.plies[idx - 1] : undefined;
    let badge: BoardBadge | null = null;
    if (p && pa && pa.classification !== "good") {
      const st = CLASS_STYLE[pa.classification];
      badge = { square: p.uci.slice(2, 4), symbol: st.symbol, color: st.color };
    }
    return { fen, last: p ? { from: p.uci.slice(0, 2), to: p.uci.slice(2, 4) } : null, lastSan: p?.san ?? null,
      arrows, highlights: [] as string[], mode: "game" as const, badge };
  }, [game, idx, demo, moment, lines, analysis, quizActive, quiz, preview]);

  const tactics = useMemo(() => (view ? tacticsShown(view.fen, view.last, view.lastSan) : []), [view]);

  // ---- sounds: one per forward step, plus a chime when a tactic appears ----
  const prevView = useRef<{ mode: string; key: string; step: number } | null>(null);
  useEffect(() => {
    if (!view) return;
    const key = view.mode === "demo" ? `demo:${demo?.line}` : view.mode;
    const step = view.mode === "demo" ? demo?.plies ?? 0 : view.mode === "game" ? idx : -1;
    const prev = prevView.current;
    prevView.current = { mode: view.mode, key, step };
    if (!prev || prev.key !== key || step !== prev.step + 1 || !view.lastSan) return;
    playSound(soundForSan(view.lastSan));
    if (tactics.length) setTimeout(() => playSound("tactic"), 300);
  }, [view, demo?.line, demo?.plies, idx, tactics.length]);

  const currentEval = analysis ? (idx === 0 ? analysis.plies[0]?.evalBefore : analysis.plies[idx - 1]?.evalAfter) : undefined;

  const counts = useMemo(() => {
    const out = { w: {} as Record<string, number>, b: {} as Record<string, number> };
    for (const p of analysis?.plies ?? []) out[p.color][p.classification] = (out[p.color][p.classification] ?? 0) + 1;
    return out;
  }, [analysis]);

  if (error) return <div className="p-8 text-red-400">{error}</div>;
  if (!game || !view) return <div className="p-8 text-zinc-400 animate-pulse">Loading game…</div>;

  const me = game.userColor === "b" ? game.black : game.white;
  const opp = game.userColor === "b" ? game.white : game.black;
  const mineMoments = analysis?.keyMoments ?? [];
  const chances = analysis ? findChances(analysis.plies, game.userColor) : [];
  const punishedCount = chances.filter((c) => c.punished).length;
  const fmtPly = (ply: number) => { const gp = game.plies[ply - 1]; return `${gp.moveNumber}${gp.color === "w" ? "." : "…"} ${gp.san}`; };
  const a = moment ? analysis?.plies[moment - 1] : null;
  const movePly = moment ? game.plies[moment - 1] : null;
  const momentIdx = moment ? mineMoments.indexOf(moment) : -1;
  const demoLine = demo ? lineOf(demo.line) : undefined;
  const loser = game.white.result === "win" ? game.black : game.white;
  const resultText = game.userResult === "draw" ? "Draw" : game.userResult === "win" ? "You won" : game.userResult === "loss" ? "You lost" : "";
  const reason = END_REASON[game.userResult === "draw" ? game.white.result : loser.result] ?? "";

  // "Ask the coach" asks about the position on the board: the move about to be played from it.
  const askPly = idx < n ? game.plies[idx] : null;
  const showAskLine = (uci: string[], plies: number) => {
    stopAnim();
    setDemo(null);
    setPreview(plies ? { at: idx, uci, plies } : null);
  };

  const setQuizPref = (v: boolean) => {
    setQuizFirst(v);
    window.localStorage.setItem("blindspot-quiz-first", v ? "1" : "0");
    if (!v && quiz) setQuiz({ ...quiz, status: "done" });
  };

  return (
    <div className="w-full max-w-[1400px] mx-auto px-4 py-6 grid gap-8 lg:grid-cols-[minmax(320px,620px)_1fr]">
      {/* ---------- left: board (stays in view on wide screens while you read the coach) ---------- */}
      <div className="space-y-2 lg:sticky lg:top-14 lg:self-start lg:max-h-[calc(100vh-3.5rem)] lg:overflow-y-auto lg:pt-2 lg:pb-6 lg:pr-1 [scrollbar-width:none]">
        <div className="flex items-center justify-between text-sm">
          <Link href={`/player/${username}`} className="px-3 py-1 rounded-full bg-white/5 border border-white/10 text-zinc-300 hover:text-white hover:bg-white/10 transition-colors">← {username}</Link>
          <div className="flex items-center gap-3">
            <button onClick={() => { const m = !muted; setMuted(m); setMutedState(m); if (!m) playSound("move"); }}
              className="w-8 h-8 grid place-items-center rounded-full hover:bg-white/10 transition-colors" title={muted ? "Sound off" : "Sound on"}>{muted ? "🔇" : "🔊"}</button>
            {game.url && <a href={game.url} target="_blank" rel="noreferrer" className="text-zinc-500 hover:text-zinc-300">{game.source === "lichess" ? "lichess" : "chess.com"} ↗</a>}
          </div>
        </div>

        {view.mode === "quiz" && quiz && (
          <div className={`rounded-md text-sm font-semibold px-3 py-1.5 text-center shadow-lg shadow-black/30 transition-colors ${quiz.status === "tried" ? (quiz.solved ? "bg-emerald-500 text-zinc-950" : "bg-red-500 text-white") : "bg-amber-400 text-zinc-950"}`}>
            {quiz.status === "tried" && quiz.attempt
              ? quiz.solved ? `${quiz.attempt.san}: nice find!` : quiz.showReply && quiz.attempt.reply?.san ? `${quiz.attempt.san}? ${quiz.attempt.reply.san}! That's the problem.` : `${quiz.attempt.san}? Watch the reply…`
              : quiz.status === "checking" ? "Checking your move…"
              : `Your move first: find a better move than ${movePly?.san} (${game.plies[(moment ?? 1) - 1].color === "w" ? "White" : "Black"} to move)`}
          </div>
        )}
        <div className="flex gap-2">
          <EvalBar whitePct={whiteWin(currentEval)} label={evalLabel(currentEval)} orientation={orientation} />
          <div className="flex-1 relative min-w-0">
            <Board
              fen={view.fen}
              orientation={orientation}
              arrows={view.arrows}
              highlights={view.highlights}
              lastMove={view.last}
              lastMoveColor={view.mode === "demo" ? "rgba(56, 189, 248, 0.42)" : view.mode === "quiz" && quiz?.attempt ? "rgba(168, 85, 247, 0.4)" : undefined}
              tactics={tactics}
              badge={view.badge}
              onMove={quiz?.status === "asking" ? tryMove : undefined}
              topLabel={<PlayerRow name={opp.username} rating={opp.rating} clock={clockAt(game, idx, game.userColor === "b" ? "w" : "b")} />}
              bottomLabel={<PlayerRow name={me.username} rating={me.rating} clock={clockAt(game, idx, game.userColor ?? "w")} you />}
            />
          </div>
        </div>

        {/* scrubber for the demo line, or game controls */}
        {view.mode === "demo" && demo && demoLine ? (
          <div className="panel !border-violet-400/25 p-3 space-y-2.5 animate-[fadeUp_250ms_ease-out_both]">
            <div className="flex items-center gap-2 text-xs">
              <span className={`px-2 py-0.5 rounded font-semibold ${demo.line === "played" ? "bg-red-900/60 text-red-200" : "bg-emerald-900/60 text-emerald-200"}`}>{LINE_TITLE[demo.line]}</span>
              <span className="text-zinc-300">{demo.plies === 0 ? "before the move" : `move ${demo.plies} of ${demoLine.san.length}: ${demoLine.san[demo.plies - 1]}`}</span>
              <button className="ml-auto text-violet-300 hover:text-white" onClick={() => { stopAnim(); setDemo(null); }}>✕ back to game</button>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => scrubTo(Math.max(0, demo.plies - 1))} className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10">◀</button>
              <button onClick={togglePlay} className="w-8 h-8 rounded-lg bg-violet-500 hover:bg-violet-400 shadow-md shadow-violet-900/60">{playing ? "❚❚" : "▶"}</button>
              <button onClick={() => scrubTo(Math.min(demoLine.uci.length, demo.plies + 1))} className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10">▶︎|</button>
              <input type="range" className="scrubber flex-1" min={0} max={demoLine.uci.length} step={1} value={demo.plies}
                onChange={(e) => scrubTo(Number(e.target.value))} aria-label="Scrub through the line" />
            </div>
            <div className="flex flex-wrap gap-1 text-xs">
              <button onClick={() => scrubTo(0)} className={`px-1.5 py-0.5 rounded-md ${demo.plies === 0 ? "bg-violet-500" : "bg-white/5 hover:bg-white/10"}`}>start</button>
              {demoLine.san.map((m, i) => (
                <button key={i} onClick={() => scrubTo(i + 1)} className={`px-1.5 py-0.5 rounded-md font-mono transition-colors ${demo.plies === i + 1 ? "bg-violet-500 text-white" : i < demo.plies ? "bg-white/15" : "bg-white/5 hover:bg-white/10"}`}>{m}</button>
              ))}
            </div>
            {demo.caption && <p className="text-sm text-zinc-100">{demo.caption}</p>}
          </div>
        ) : (
          <div className="flex justify-center"><div className="inline-flex p-1 gap-1 rounded-xl panel">
            {([["⏮", 0], ["◀", idx - 1]] as const).map(([label, target]) => (
              <button key={label} className="w-12 py-1.5 rounded-lg text-zinc-300 hover:bg-white/10 hover:text-white disabled:opacity-30 transition-colors" disabled={view.mode === "quiz"}
                onClick={() => { stopAnim(); setIdx(Math.max(0, Math.min(n, target))); }}>{label}</button>
            ))}
            <button className={`px-5 py-1.5 rounded-lg font-semibold transition-all ${autoplay ? "bg-violet-500 text-white shadow-md shadow-violet-900/60" : "bg-white/10 hover:bg-white/15"}`} onClick={toggleAutoplay}
              title="Play through the game">{autoplay ? "❚❚" : "⏵ play"}</button>
            {([["▶", idx + 1], ["⏭", n]] as const).map(([label, target]) => (
              <button key={label} className="w-12 py-1.5 rounded-lg text-zinc-300 hover:bg-white/10 hover:text-white disabled:opacity-30 transition-colors" disabled={view.mode === "quiz"}
                onClick={() => { stopAnim(); setIdx(Math.max(0, Math.min(n, target))); }}>{label}</button>
            ))}
          </div></div>
        )}

        {tactics.length > 0 && (
          <div className="space-y-1 animate-[fadeUp_250ms_ease-out_both]">
            {tactics.map((t, i) => (
              <p key={i} className="text-xs rounded-lg px-2.5 py-1.5 bg-zinc-900/70 border-l-2" style={{ borderColor: t.kind === "pin" ? "#a855f7" : t.kind === "skewer" ? "#ec4899" : "#f97316" }}>
                <b className="uppercase mr-1">{t.kind}</b>{t.text}
              </p>
            ))}
          </div>
        )}

        {analysis && <EvalGraph plies={analysis.plies} moves={game.plies} current={idx} onSelect={(i) => { stopAnim(); setDemo(null); setIdx(i); }} focus={game.userColor} />}
        {progress && (
          <div className="text-sm text-zinc-300">
            Stockfish is analyzing… {progress.done}/{progress.total} positions
            <div className="h-1.5 bg-zinc-800 rounded-full mt-1.5 overflow-hidden"><div className="h-full bg-gradient-to-r from-violet-500 to-sky-400 rounded-full transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
          </div>
        )}
        {game.userColor && (
          <div>
            <h3 className="text-xs uppercase tracking-[0.14em] text-zinc-500 mb-1.5">Your time per move</h3>
            <TimeChart plies={game.plies} analysis={analysis?.plies ?? null} color={game.userColor} onSelect={(p) => coach(p)} />
          </div>
        )}
      </div>

      {/* ---------- right: coach ---------- */}
      <div className="space-y-4 min-w-0">
        <header className="panel relative overflow-hidden p-5 space-y-4 animate-[fadeUp_350ms_ease-out_both]">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h1 className={`font-display text-2xl font-semibold tracking-tight ${game.userResult === "win" ? "text-emerald-400" : game.userResult === "loss" ? "text-red-400" : "text-zinc-200"}`}>{resultText} {reason}</h1>
            <span className="text-sm text-zinc-400">{game.opening}</span>
          </div>
          <div className="text-xs text-zinc-500">{game.timeClass} {game.timeControl} · {new Date(game.endTime * 1000).toLocaleDateString()} · {Math.ceil(n / 2)} moves</div>
          {analysis && (
            <div className="grid grid-cols-2 gap-3">
              {(["w", "b"] as const).map((c) => {
                const pl = c === "w" ? game.white : game.black;
                return (
                  <div key={c} className={`rounded-xl p-3 border ${c === game.userColor ? "bg-violet-500/10 border-violet-400/30" : "bg-white/[0.03] border-white/5"}`}>
                    <div className="flex items-baseline justify-between">
                      <span className="text-sm truncate">{c === "w" ? "♔" : "♚"} {pl.username}</span>
                      <span className="font-display text-2xl font-semibold">{analysis.accuracy[c]}<span className="text-xs text-zinc-500 font-normal ml-0.5">acc</span></span>
                    </div>
                    <div className="flex gap-2 mt-1 text-xs">
                      {(["blunder", "mistake", "inaccuracy"] as const).map((k) => (
                        <span key={k} style={{ color: CLASS_STYLE[k].color }} title={CLASS_STYLE[k].label}>{counts[c][k] ?? 0} {CLASS_STYLE[k].symbol}</span>
                      ))}
                      <span className="text-emerald-400" title="Best moves">{counts[c].best ?? 0} ★</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <div className="flex flex-wrap gap-4 text-sm text-zinc-400">
            <Toggle checked={useAI} onChange={(v) => { setUseAI(v); if (moment) coach(moment, v, false); }}>AI coach</Toggle>
            <Toggle checked={quizFirst} onChange={setQuizPref}>Quiz me first</Toggle>
          </div>
        </header>

        {hits.length > 0 && (
          <section className="panel p-4 space-y-2 animate-[fadeUp_350ms_ease-out_both]">
            <h2 className="text-xs uppercase tracking-[0.14em] text-zinc-400">♘ Repertoire check</h2>
            {hits.map((h) => {
              const gp = game.plies[h.ply - 1];
              const num = `${gp.moveNumber}${gp.color === "w" ? "." : "…"}`;
              const lab = `/openings/${username}?color=${h.color}&opening=${encodeURIComponent(h.family)}`;
              return (
                <div key={h.ply} className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2 text-sm border ${h.kind === "leak" ? "bg-red-500/[0.07] border-red-400/25" : "bg-emerald-500/[0.07] border-emerald-400/25"}`}>
                  <button className="text-left flex-1 min-w-52" onClick={() => { stopAnim(); setDemo(null); setQuiz(null); setIdx(h.ply - 1); }}>
                    {h.kind === "leak"
                      ? <>At <b className="font-mono">{num} {h.san}</b> you repeated a known {h.family} habit ({h.habitCount} games, −{h.winLoss}% each). Stockfish plays <b className="font-mono text-emerald-300">{h.bestSan}</b>.</>
                      : <>At <b className="font-mono">{num} {h.san}</b> you avoided your usual <b className="font-mono">{h.habit}</b> ({h.habitCount} games, −{h.winLoss}%).{h.san === h.bestSan ? " That's Stockfish's move. 👏" : ""}</>}
                  </button>
                  {h.kind === "leak" && <Link href={`${lab}&drill=${h.leakId}`} className="px-2.5 py-1 rounded-md bg-violet-500 hover:bg-violet-400 text-xs font-semibold">🎯 Drill it</Link>}
                </div>
              );
            })}
          </section>
        )}

        {moment && a && movePly && (
          <section ref={coachRef} className="panel p-5 space-y-4">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="font-display text-2xl font-semibold">
                {movePly.moveNumber}{movePly.color === "w" ? "." : "…"} {movePly.san}
                <span className="ml-2 text-sm" style={{ color: CLASS_STYLE[a.classification].color }}>{CLASS_STYLE[a.classification].label}</span>
              </h2>
              {!quizActive && !a.isBest && <span className="text-sm text-zinc-400">Best was <b className="text-emerald-400">{a.bestSan}</b></span>}
              <span className="text-sm text-zinc-500">win chance −{a.winLoss}% · {movePly.timeSpent ?? "?"}s spent</span>
            </div>

            {(() => {
              const c = chances.find((x) => x.replyPly === moment && !x.punished);
              return c ? (
                <p className="text-sm rounded-lg px-3 py-2 bg-amber-950/40 border border-amber-500/20 text-amber-100">
                  Your opponent had just played <b className="font-mono">{fmtPly(c.oppPly)}</b>, a mistake worth <b>+{c.gift}%</b> to you.
                  {quizActive ? " How do you punish it?" : ` ${a.bestSan} would have cashed in.`}
                </p>
              ) : null;
            })()}

            {quizActive && quiz && (
              <QuizCard quiz={quiz} played={movePly.san} onRetry={retry} onReveal={reveal} onNext={training ? nextPuzzle : undefined} />
            )}

            {!quizActive && (
              <>
                {quiz?.attempt && (
                  <p className={`text-sm rounded-lg px-3 py-2 ${quiz.solved ? "bg-emerald-950/60 text-emerald-200" : "bg-zinc-800 text-zinc-300"}`}>
                    {quiz.solved ? `✓ You found ${quiz.attempt.san}${quiz.attempt.isBest ? ", the engine's top move" : ", a strong move"}.` : `You tried ${quiz.attempt.san}. Here's what the engine prefers.`}
                  </p>
                )}
                {explaining && <p className="text-sm text-zinc-400 animate-pulse">{useAI ? "Your coach is looking at the position…" : "Building explanation…"}</p>}
                {expl && (
                  <div className="space-y-4 animate-[fadeUp_350ms_ease-out_both]">
                    <p className="font-display text-xl leading-snug text-white">{expl.headline}</p>
                    <Field title="Take this with you" text={expl.lesson} accent />
                    <Field title="What went wrong" text={expl.whatWentWrong} />
                    {moreFor === moment ? (
                      <div className="space-y-4 animate-[fadeUp_250ms_ease-out_both]">
                        <Field title={`Why ${a.bestSan} is better`} text={expl.whyBestIsBetter} />
                        <Field title="The idea" text={expl.theIdea} />
                        {expl.personalNote && <Field title="Your pattern" text={expl.personalNote} personal />}
                        <button onClick={() => setMoreFor(null)} className="text-xs text-violet-300 hover:text-violet-200">Show less</button>
                      </div>
                    ) : (
                      <button onClick={() => setMoreFor(moment)} className="text-sm text-violet-300 hover:text-violet-200">
                        Read more: why {a.bestSan} is better, the idea{expl.personalNote ? ", your pattern" : ""} ↓
                      </button>
                    )}

                    {expl.demo.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="text-xs uppercase tracking-[0.14em] text-zinc-500">Walk me through it</h3>
                        <div className="flex flex-wrap gap-2">
                          <button onClick={() => (touring ? stopAnim() : tour())}
                            className={`px-3.5 py-1.5 text-sm ${touring ? "rounded-lg font-semibold bg-violet-500 text-white" : "btn-primary"}`}>
                            {touring ? "❚❚ Stop" : "▶ Play the walkthrough"}
                          </button>
                          {expl.demo.map((s, i) => (
                            <button key={i} onClick={() => runStep(i)}
                              className={`px-3 py-1.5 rounded-lg text-sm border transition-colors ${demo?.step === i ? "bg-violet-500/25 border-violet-400/60 text-white" : "bg-white/5 border-white/10 hover:bg-white/10"}`}>
                              {i + 1}. {s.line === "played" ? (s.plies <= 1 ? "Your move" : "What happens") : s.plies === 0 ? "The better move" : "Why it works"}
                            </button>
                          ))}
                          {!touring && demo?.step !== null && demo?.step !== undefined && demo.step < expl.demo.length - 1 && !playing && (
                            <button onClick={() => runStep(demo.step! + 1)} className="px-3 py-1.5 rounded-lg text-sm bg-violet-500 hover:bg-violet-400">Next step →</button>
                          )}
                        </div>
                      </div>
                    )}

                    <button onClick={() => setShowLines((v) => !v)} aria-expanded={showLines}
                      className="w-full flex items-center justify-between rounded-lg px-3 py-2 text-sm bg-white/[0.03] border border-white/10 hover:bg-white/[0.06]">
                      <span><b>Compare the lines</b> <span className="text-zinc-400">your move vs Stockfish{lines.length > 2 ? " and another good move" : ""}, move by move</span></span>
                      <span className="text-zinc-400">{showLines ? "▴" : "▾"}</span>
                    </button>
                    {showLines && <div className="grid sm:grid-cols-2 gap-3 animate-[fadeUp_250ms_ease-out_both]">
                      {lines.map((l) => (
                        <div key={l.label} className={`rounded-xl border p-3.5 text-sm bg-gradient-to-b ${l.label === "played" ? "border-red-500/25 from-red-500/[0.07]" : "border-emerald-500/25 from-emerald-500/[0.07]"} to-transparent`}>
                          <div className="flex justify-between mb-1">
                            <button className="font-semibold hover:underline" onClick={() => scrubTo(0, l.label)}>{LINE_TITLE[l.label]}</button>
                            <span className="text-zinc-400">{l.mate !== null ? `M${Math.abs(l.mate)}${l.mate > 0 ? "" : " against"}` : l.evalCp !== null ? `${l.evalCp > 0 ? "+" : ""}${(l.evalCp / 100).toFixed(1)}` : ""}</span>
                          </div>
                          <div className="flex flex-wrap gap-1 mb-2">
                            {l.san.map((m, i) => (
                              <button key={i} onClick={() => scrubTo(i + 1, l.label)}
                                className={`px-1.5 py-0.5 rounded-md font-mono transition-colors ${demo?.line === l.label && demo.plies === i + 1 ? "bg-violet-500 text-white" : "bg-white/5 hover:bg-white/10"}`}>{m}</button>
                            ))}
                          </div>
                          <ul className="text-xs text-zinc-400 space-y-0.5 list-disc pl-4">
                            {l.notes.filter((x) => !/captures|gives check|^After .*: /.test(x)).map((x, i) => <li key={i}>{x}</li>)}
                          </ul>
                        </div>
                      ))}
                    </div>}

                    <div className="flex flex-wrap gap-1.5">
                      {expl.tags.map((t) => <span key={t} className="text-xs px-2.5 py-0.5 rounded-full bg-violet-500/10 border border-violet-400/20 text-violet-200">{TAG_LABEL[t] ?? t}</span>)}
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
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {analysis && (
          <section>
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-display text-lg font-semibold">Your key moments <span className="text-zinc-500 font-sans text-sm font-normal">{mineMoments.length}</span></h2>
              {mineMoments.length > 1 && momentIdx >= 0 && (
                <div className="flex gap-1 text-sm">
                  <button disabled={momentIdx <= 0} onClick={() => coach(mineMoments[momentIdx - 1])} className="px-2.5 py-0.5 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-30">‹ prev</button>
                  <button disabled={momentIdx >= mineMoments.length - 1} onClick={() => coach(mineMoments[momentIdx + 1])} className="px-2.5 py-0.5 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-30">next ›</button>
                </div>
              )}
            </div>
            {mineMoments.length === 0 && <p className="text-sm text-zinc-400">No inaccuracies or worse. Clean game!</p>}
            <div className="flex flex-wrap gap-2">
              {mineMoments.filter((p, i) => allMoments || i < MOMENTS_SHOWN || p === moment).map((p) => {
                const pa = analysis.plies[p - 1];
                const gp = game.plies[p - 1];
                const st = CLASS_STYLE[pa.classification];
                return (
                  <button key={p} onClick={() => coach(p)}
                    className={`px-3 py-1.5 rounded-lg text-sm border transition-all ${moment === p ? "bg-white/10 border-violet-400/60 shadow-md shadow-violet-950/60" : "bg-zinc-900/60 border-white/5 hover:border-white/20 hover:-translate-y-0.5"}`}>
                    <span style={{ color: st.color }} className="font-bold mr-1">{st.symbol}</span>
                    {gp.moveNumber}{gp.color === "w" ? "." : "…"} {gp.san}
                    <span className="text-zinc-500 ml-1">−{Math.round(pa.winLoss)}%</span>
                  </button>
                );
              })}
              {mineMoments.length > MOMENTS_SHOWN && (
                <button onClick={() => setAllMoments((v) => !v)} className="px-3 py-1.5 rounded-lg text-sm text-violet-300 hover:text-violet-200">
                  {allMoments ? "Fewer" : `+${mineMoments.length - MOMENTS_SHOWN} smaller`}
                </button>
              )}
            </div>
          </section>
        )}

        {analysis && chances.length > 0 && (
          <section>
            <div className="flex items-baseline justify-between mb-2 gap-3">
              <h2 className="font-display text-lg font-semibold">Your opponent&apos;s mistakes <span className="text-zinc-500 font-sans text-sm font-normal">{chances.length}</span></h2>
              <span className="text-sm text-zinc-400">You punished <b className={punishedCount === chances.length ? "text-emerald-400" : "text-zinc-200"}>{punishedCount} of {chances.length}</b></span>
            </div>
            <div className="space-y-1.5">
              {chances.filter((c) => allChances || !c.punished || moment === c.replyPly).map((c) => (
                <div key={c.oppPly} className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2 text-sm border ${moment === c.replyPly ? "bg-white/10 border-violet-400/60" : c.punished ? "bg-emerald-950/30 border-emerald-500/15" : "bg-amber-950/30 border-amber-500/20"}`}>
                  <button className="text-left flex-1 min-w-52" title="Show the position after their mistake"
                    onClick={() => { stopAnim(); setDemo(null); setQuiz(null); setMoment(null); setIdx(c.oppPly); }}>
                    <b className="font-mono">{fmtPly(c.oppPly)}</b> gave you <span className="text-emerald-400">+{c.gift}%</span>
                    {c.punished
                      ? <> · ✓ you answered <b className="font-mono">{game.plies[c.replyPly - 1].san}</b>{c.givenBack > 0 ? <span className="text-zinc-500"> (kept {c.kept}%)</span> : null}</>
                      : <> · you played <b className="font-mono">{game.plies[c.replyPly - 1].san}</b> and gave back <span className="text-amber-300">{c.givenBack}%</span></>}
                  </button>
                  {!c.punished && (
                    <button onClick={() => coach(c.replyPly)} className="px-2.5 py-1 rounded-md bg-amber-500/90 hover:bg-amber-400 text-zinc-950 text-xs font-semibold">
                      Find the punishment
                    </button>
                  )}
                </div>
              ))}
              {punishedCount > 0 && (
                <button onClick={() => setAllChances((v) => !v)} className="text-sm text-violet-300 hover:text-violet-200">
                  {allChances ? "Hide the ones you punished" : punishedCount === chances.length ? `Show all ${chances.length} (you punished every one ✓)` : `Show the ${punishedCount} you punished`}
                </button>
              )}
            </div>
          </section>
        )}

        {analysis && askPly && !quizActive && (
          <AskCoach key={idx} username={username} id={id} ply={idx + 1} useAI={useAI}
            label={`before ${askPly.moveNumber}${askPly.color === "w" ? "." : "…"} ${askPly.san}`} mover={askPly.color === "w" ? "White" : "Black"}
            shown={preview && preview.at === idx && !demo ? { uci: preview.uci[0], plies: preview.plies } : null}
            onShowLine={showAskLine} />
        )}
        {analysis && analysis.depth <= BACKFILL_DEPTH && !progress && (
          <p className="text-xs rounded-lg border border-amber-400/30 bg-amber-500/10 text-amber-200 px-3 py-2">
            Quick review (Stockfish depth {analysis.depth}, from the whole-history review): it finds most mistakes, but the best move can be off.{" "}
            <button className="underline font-semibold" onClick={() => runAnalysis(true)}>Full-depth review</button>
          </p>
        )}
        {analysis && <MoveList game={game} analysis={analysis} idx={view.mode === "game" ? idx : -1} onPick={(p) => { stopAnim(); setDemo(null); setQuiz(null); setIdx(p); }} onCoach={(p) => coach(p)} />}
        {analysis && (
          <button className="text-xs text-zinc-500 underline" onClick={() => runAnalysis(true)}>Re-run engine analysis</button>
        )}
      </div>
    </div>
  );
}

function QuizCard({ quiz, played, onRetry, onReveal, onNext }: { quiz: Quiz; played: string; onRetry: () => void; onReveal: () => void; onNext?: () => void }) {
  const at = quiz.attempt;
  const days = at?.puzzle ? Math.round((at.puzzle.due - at.puzzle.lastSeen) / 86_400_000) : 0;
  return (
    <div className="space-y-3 animate-[fadeUp_300ms_ease-out_both]">
      {quiz.status === "asking" && (
        <div className="rounded-xl bg-gradient-to-br from-amber-400/15 to-amber-400/[0.03] border border-amber-400/40 p-4">
          <p className="font-semibold text-amber-200">Your move first</p>
          <p className="text-sm text-zinc-300 mt-1">
            You played <b>{played}</b> here and it cost you. Before the coach explains, find a better move: click or drag a piece on the board.
            {quiz.tries > 0 && " Take another look at what your opponent is threatening."}
          </p>
        </div>
      )}
      {quiz.status === "checking" && <p className="text-sm text-zinc-400 animate-pulse">Stockfish is checking your move…</p>}
      {quiz.status === "tried" && at && (
        <div className={`rounded-xl p-4 border ${quiz.solved ? "bg-emerald-950/50 border-emerald-700/60" : "bg-red-950/40 border-red-800/60"} ${quiz.solved ? "" : "animate-[shake_380ms_ease-in-out]"}`}>
          {quiz.solved ? (
            <p className="text-emerald-200"><b>{at.isBest ? "Spot on!" : "Good find!"}</b> {at.san} {at.isBest ? "is exactly what the engine plays." : `holds the position (only −${at.winLoss}% win chance).`}</p>
          ) : at.isPlayed ? (
            <p className="text-red-200"><b>That&apos;s the game move.</b> Look at what your opponent can do after it{at.reply?.san ? `: ${at.reply.san}` : ""}.</p>
          ) : (
            <p className="text-red-200"><b>{at.san} is {/^[aeiou]/i.test(CLASS_STYLE[at.classification].label) ? "an" : "a"} {CLASS_STYLE[at.classification].label.toLowerCase()}</b> (−{at.winLoss}% win chance).{at.reply?.san ? ` Your opponent answers ${at.reply.san}.` : ""}</p>
          )}
        </div>
      )}
      <div className="flex gap-2">
        {quiz.status === "tried" && !quiz.solved && <button onClick={onRetry} className="px-3.5 py-1.5 rounded-lg bg-amber-400 text-zinc-950 font-semibold hover:bg-amber-300 transition-colors">Try again</button>}
        <button onClick={onReveal} className={`px-3.5 py-1.5 rounded-lg transition-colors ${quiz.solved ? "bg-emerald-500 text-zinc-950 hover:bg-emerald-400 font-semibold" : "bg-white/5 border border-white/10 hover:bg-white/10"}`}>
          {quiz.solved ? "See the explanation →" : quiz.tries >= 2 ? "Show me the answer" : "Skip, just explain it"}
        </button>
        {onNext && quiz.status === "tried" && (
          <button onClick={onNext} className="btn-primary px-3.5 py-1.5">Next puzzle →</button>
        )}
      </div>
      {quiz.status === "tried" && at?.puzzle && (
        <p className="text-xs text-zinc-500">
          {quiz.solved ? `Saved to your blindspot trainer: you'll see this again in ${days} day${days === 1 ? "" : "s"}.` : "Saved to your blindspot trainer: it comes back until you solve it."}
        </p>
      )}
    </div>
  );
}

function clockAt(game: Game, idx: number, color: "w" | "b"): number | null {
  for (let i = idx - 1; i >= 0; i--) if (game.plies[i].color === color) return game.plies[i].clockAfter;
  return null;
}

function PlayerRow({ name, rating, clock, you }: { name: string; rating: number; clock: number | null; you?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <span className={`truncate ${you ? "font-semibold" : ""}`}>{name} <span className="text-zinc-500">({rating})</span>{you && <span className="ml-1.5 text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200">you</span>}</span>
      {clock !== null && <span className="font-mono text-xs bg-zinc-900/80 border border-white/10 px-2 py-0.5 rounded-md">{fmtClock(clock)}</span>}
    </div>
  );
}

function Field({ title, text, accent, personal }: { title: string; text: string; accent?: boolean; personal?: boolean }) {
  return (
    <div className={accent ? "rounded-lg bg-emerald-500/[0.07] border-l-2 border-emerald-400 px-3 py-2" : personal ? "rounded-lg bg-violet-500/[0.08] border-l-2 border-violet-400 px-3 py-2" : ""}>
      <h3 className={`text-xs uppercase tracking-[0.14em] mb-0.5 ${accent ? "text-emerald-300/80" : personal ? "text-violet-300/80" : "text-zinc-500"}`}>{title}</h3>
      <p className="text-sm text-zinc-200 leading-relaxed">{text}</p>
    </div>
  );
}

function MoveList({ game, analysis, idx, onPick, onCoach }: { game: Game; analysis: GameAnalysis; idx: number; onPick: (ply: number) => void; onCoach: (ply: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-ply="${idx}"]`);
    const box = ref.current;
    if (el && box) box.scrollTo({ top: el.offsetTop - box.clientHeight / 2, behavior: "smooth" });
  }, [idx]);
  const rows = [];
  for (let i = 0; i < game.plies.length; i += 2) rows.push([game.plies[i], game.plies[i + 1]]);
  return (
    <section>
      <h2 className="font-display text-lg font-semibold mb-2">Moves</h2>
      <div ref={ref} className="panel relative grid grid-cols-[2.5rem_1fr_1fr] text-sm max-h-72 overflow-y-auto p-1">
        {rows.map(([w, b]) => (
          <div key={w.ply} className="contents">
            <span className="text-zinc-500 px-2 py-0.5">{w.moveNumber}.</span>
            {[w, b].map((p) => {
              if (!p) return <span key="empty" />;
              const a = analysis.plies[p.ply - 1];
              const st = CLASS_STYLE[a.classification];
              const bad = ["inaccuracy", "mistake", "blunder"].includes(a.classification);
              return (
                <button key={p.ply} data-ply={p.ply} onClick={() => (bad && p.color === game.userColor ? onCoach(p.ply) : onPick(p.ply))}
                  className={`text-left px-2 py-0.5 rounded-md transition-colors hover:bg-white/10 ${idx === p.ply ? "bg-violet-500/30 text-white" : ""}`}>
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

function Toggle({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-2.5 cursor-pointer select-none hover:text-zinc-200">
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className={`relative w-9 h-5 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-violet-400 ${checked ? "bg-violet-500" : "bg-zinc-700"}`}>
        <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-4" : ""}`} />
      </span>
      {children}
    </label>
  );
}

"use client";
import { DEMO } from "@/lib/demo";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import Board, { type BoardArrow } from "./Board";
import MiniBoard from "./MiniBoard";
import { leakId, positionKey, scorePct, type Leak, type MoveVerdict, type OpeningReport, type RepNode, type Trouble } from "@/lib/openings";
import { CLASS_STYLE, playUci, readNdjson, type PuzzleInfo } from "@/lib/ui";
import { playSound, soundForSan } from "@/lib/sound";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
type PathMove = { san: string; uci: string };

interface Fav {
  family: string;
  color: "w" | "b";
  games: number;
  wins: number;
  draws: number;
  losses: number;
  scanned: { createdAt: number; stale: boolean; leaks: number; topLeak: Leak | null } | null;
}

interface Judged {
  san: string;
  uci: string;
  isBest: boolean;
  winLoss: number;
  classification: MoveVerdict["classification"];
  bestSan: string | null;
  bestUci: string | null;
  bestLine: string[];
  alternatives: string[];
  puzzle: PuzzleInfo | null;
}

interface Drill {
  kind: "line" | "leak";
  leak: Leak | null;
  start: PathMove[];
  path: PathMove[];
  status: "you" | "checking" | "feedback" | "opp" | "done";
  judged: Judged | null;
  tries: number;
  moves: number; // your moves played in the drill
  good: number; // of those, engine-approved on the first try
  fixed: number; // positions where you found a better move than your usual one
  note: string | null;
}

const ln = (p: PathMove[], from = 0) =>
  p.map((m, i) => ((from + i) % 2 === 0 ? `${(from + i) / 2 + 1}. ` : i === 0 ? `${Math.ceil((from + i) / 2)}… ` : "") + m.san).join(" ");
const sideName = (c: "w" | "b") => (c === "w" ? "White" : "Black");
const pct = (x: number) => `${Math.round(x)}%`;

export default function OpeningLab({ username }: { username: string }) {
  const [favs, setFavs] = useState<Fav[] | null>(null);
  const [sel, setSel] = useState<{ color: "w" | "b"; family: string } | null>(null);
  const [report, setReport] = useState<OpeningReport | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [path, setPath] = useState<PathMove[]>([]);
  const [drill, setDrill] = useState<Drill | null>(null);
  const [lineWanted, setLineWanted] = useState(false); // ?drill=line (from Drills): start the line drill when the report is in
  const [coachBusy, setCoachBusy] = useState(false);
  const [coachErr, setCoachErr] = useState<string | null>(null);
  const [showPlayable, setShowPlayable] = useState(false);
  const [bulk, setBulk] = useState<{ name: string; i: number; n: number } | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/openings?username=${encodeURIComponent(username)}`).then((r) => r.json()).then((d) => {
      if (!alive) return;
      const list: Fav[] = d.openings ?? [];
      setFavs(list);
      const fromUrl = new URLSearchParams(window.location.search);
      const c = fromUrl.get("color"), f = fromUrl.get("opening");
      const pick = list.find((o) => o.color === c && o.family === f) ?? list[0];
      if (pick) setSel({ color: pick.color, family: pick.family });
    });
    return () => { alive = false; };
  }, [username]);

  const scan = useCallback(async (s: { color: "w" | "b"; family: string }, force = false) => {
    setError(null);
    setProgress({ done: 0, total: 1 });
    const res = await fetch("/api/openings/scan", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, color: s.color, family: s.family, force }),
    });
    if (!res.ok) { setProgress(null); return setError((await res.json()).error); }
    await readNdjson(res, (m) => {
      if (m.type === "progress") setProgress({ done: m.done as number, total: m.total as number });
      if (m.type === "done") {
        const r = m.report as OpeningReport;
        setReport(r);
        const want = autoDrill.current;
        const leak = want ? r.leaks.find((l) => leakId(r.color, l.key, l.uci) === want) : undefined;
        autoDrill.current = null;
        if (want === "line") setLineWanted(true); // from Drills: play the whole opening as a line
        if (leak) {
          setPath(leak.path);
          setDrill({ kind: "leak", leak, start: leak.path, path: leak.path, status: "you", judged: null, tries: 0, moves: 0, good: 0, fixed: 0, note: null });
        }
      }
      if (m.type === "error") setError(m.message as string);
    });
    setProgress(null);
  }, [username]);

  useEffect(() => {
    if (!sel) return;
    let cancelled = false;
    // Defer so the state updates happen outside the effect body.
    const t = setTimeout(() => {
      if (cancelled) return;
      setReport(null);
      setPath([]);
      setDrill(null);
      const url = new URL(window.location.href);
      url.searchParams.set("color", sel.color);
      url.searchParams.set("opening", sel.family);
      url.searchParams.delete("drill");
      window.history.replaceState(null, "", url);
      void scan(sel);
    }, 0);
    return () => { cancelled = true; clearTimeout(t); };
  }, [sel, scan]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  // Arriving from a game review with ?drill=<leak id>: start that drill once the report is in.
  const autoDrill = useRef<string | null>(typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("drill"));

  const tree = report?.tree;
  const shownPath = drill ? drill.path : path;
  const pos = useMemo(() => playUci(START, shownPath.map((m) => m.uci)), [shownPath]);
  const key = positionKey(pos.fen);
  const node: RepNode | undefined = tree?.nodes[key];
  const nr = report?.nodes[key];
  const turn = pos.fen.split(" ")[1] as "w" | "b";
  const orientation = (report?.color ?? sel?.color) === "b" ? "black" : "white";

  // ---------- drill ----------
  const oppMove = useCallback((d: Drill) => {
    const n = tree?.nodes[positionKey(playUci(START, d.path.map((m) => m.uci)).fen)];
    const choices = n?.moves ?? [];
    if (!choices.length || d.path.length >= 24) {
      setDrill({ ...d, status: "done", note: choices.length ? "That's the end of your opening phase." : "Your games don't go further down this line: you know this opening as far as your games do." });
      return;
    }
    // Opponents reply the way your real opponents do: weighted by how often they played each move.
    const total = choices.reduce((s, m) => s + m.count, 0);
    let r = Math.random() * total;
    const pick = choices.find((m) => (r -= m.count) < 0) ?? choices[0];
    setDrill({ ...d, status: "opp" });
    const j = d.judged;
    const said = j ? (j.isBest ? `✓ ${j.san} is Stockfish's move. ` : j.winLoss < 5 ? `✓ ${j.san} is fine. ` : "") : "";
    const share = Math.round((pick.count / total) * 100);
    timer.current = setTimeout(() => {
      playSound(soundForSan(pick.san));
      setDrill({
        ...d, path: [...d.path, { san: pick.san, uci: pick.uci }], status: "you", judged: null, tries: 0,
        note: `${said}They reply ${pick.san}: ${share}% of your opponents play that here. Your move.`,
      });
    }, 550);
  }, [tree]);

  const startDrill = (leak: Leak | null) => {
    if (!report) return;
    if (timer.current) clearTimeout(timer.current);
    const start = leak ? leak.path : [];
    const d: Drill = { kind: leak ? "leak" : "line", leak, start, path: start, status: "you", judged: null, tries: 0, moves: 0, good: 0, fixed: 0, note: null };
    const t = playUci(START, start.map((m) => m.uci)).fen.split(" ")[1];
    if (!leak && t !== report.color) oppMove(d);
    else setDrill(d);
    boardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  // Arriving from Drills with ?drill=line: start the line drill once the report is in.
  useEffect(() => {
    if (!lineWanted || !report) return;
    const t = setTimeout(() => { setLineWanted(false); startDrill(null); }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- startDrill reads the current report; run once per arrival
  }, [lineWanted, report]);

  const onDrillMove = (from: string, to: string, promotion?: string) => {
    if (!drill || drill.status !== "you" || !report) return false;
    const uci = from + to + (promotion ?? "");
    const fen = pos.fen;
    let san: string;
    try {
      san = new Chess(fen).move({ from, to, promotion }).san;
    } catch {
      return false;
    }
    // Show the move right away; it is taken back if Stockfish says it is a mistake.
    playSound(soundForSan(san));
    setDrill({ ...drill, path: [...drill.path, { san, uci }], status: "checking" });
    const leak = drill.kind === "leak" && drill.leak ? leakId(report.color, drill.leak.key, drill.leak.uci) : undefined;
    fetch("/api/openings/judge", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, fen, uci, leak, first: drill.tries === 0 }),
    }).then((r) => r.json()).then((j: Judged & { error?: string }) => {
      if (j.error) return setDrill({ ...drill, status: "you", note: j.error });
      const good = j.isBest || j.winLoss < 5;
      playSound(good ? "good" : "bad");
      const usual = node?.moves[0];
      const fixedHabit = good && usual && usual.uci !== uci && (nr?.verdicts.find((v) => v.uci === usual.uci)?.winLoss ?? 0) >= 5;
      const next: Drill = {
        ...drill,
        path: good ? [...drill.path, { san: j.san, uci: j.uci }] : drill.path,
        status: "feedback",
        judged: j,
        tries: drill.tries + 1,
        moves: drill.tries === 0 ? drill.moves + 1 : drill.moves,
        good: drill.tries === 0 && good ? drill.good + 1 : drill.good,
        fixed: fixedHabit ? drill.fixed + 1 : drill.fixed,
      };
      if (good) setDrill(next);
      else {
        // Leave the mistake on the board for a moment, with the opponent's punishing reply hinted in the text.
        setDrill({ ...next, path: [...drill.path, { san: j.san, uci: j.uci }] });
        timer.current = setTimeout(() => setDrill((d) => (d && d.status === "feedback" ? { ...d, path: drill.path } : d)), 1100);
      }
      if (good && drill.kind === "line") {
        timer.current = setTimeout(() => oppMove(next), 1400);
      } else if (good) {
        setDrill({ ...next, status: "done" });
      }
    }).catch(() => setDrill({ ...drill, status: "you", note: "Couldn't reach the engine. Try again." }));
    return true;
  };

  const showBest = () => {
    if (!drill?.judged?.bestUci || !drill.judged.bestSan) return;
    const next: Drill = { ...drill, path: [...drill.path, { san: drill.judged.bestSan, uci: drill.judged.bestUci }], status: drill.kind === "leak" ? "done" : "feedback", judged: { ...drill.judged, san: drill.judged.bestSan, uci: drill.judged.bestUci, isBest: true, winLoss: 0, classification: "best" }, note: "Here's Stockfish's move." };
    playSound(soundForSan(drill.judged.bestSan));
    setDrill(next);
    if (drill.kind === "line") timer.current = setTimeout(() => oppMove(next), 1600);
  };

  // ---------- board decorations ----------
  const arrows: BoardArrow[] = [];
  if (!drill && nr && node) {
    const usual = node.moves[0];
    const usualV = nr.verdicts.find((v) => v.uci === usual?.uci);
    if (usual && usual.uci !== nr.best.uci && node.toMove === report?.color) {
      arrows.push({ from: usual.uci.slice(0, 2), to: usual.uci.slice(2, 4), color: usualV && usualV.winLoss >= 5 ? "red" : "blue" });
    }
    arrows.push({ from: nr.best.uci.slice(0, 2), to: nr.best.uci.slice(2, 4), color: "green" });
  }
  if (drill?.status === "feedback" && drill.judged && !(drill.judged.isBest || drill.judged.winLoss < 5) && drill.tries >= 2 && drill.judged.bestUci) {
    arrows.push({ from: drill.judged.bestUci.slice(0, 2), to: drill.judged.bestUci.slice(2, 4), color: "green" });
  }

  const goTo = (p: PathMove[]) => {
    if (timer.current) clearTimeout(timer.current);
    setDrill(null);
    setPath(p);
    const last = p[p.length - 1];
    if (last) playSound(soundForSan(last.san));
    boardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const exploreMove = (from: string, to: string, promotion?: string) => {
    try {
      const c = new Chess(pos.fen);
      const m = c.move({ from, to, promotion });
      setPath([...path, { san: m.san, uci: from + to + (promotion ?? "") }]);
      playSound(soundForSan(m.san));
      return true;
    } catch {
      return false;
    }
  };

  const askCoach = async (force = false) => {
    if (!report) return;
    setCoachBusy(true);
    setCoachErr(null);
    const res = await fetch("/api/openings/coach", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, color: report.color, family: report.family, force }) });
    const d = await res.json();
    setCoachBusy(false);
    if (d.error) return setCoachErr(d.error);
    setReport({ ...report, ideas: report.ideas ? { ...report.ideas, coach: d.coach } : null });
  };

  // Scan every favourite that has no report yet, one after another, without leaving the current one.
  const scanAll = async () => {
    const todo = (favs ?? []).filter((o) => !o.scanned || o.scanned.stale);
    for (const [i, o] of todo.entries()) {
      setBulk({ name: `${o.family} as ${sideName(o.color)}`, i: i + 1, n: todo.length });
      const res = await fetch("/api/openings/scan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, color: o.color, family: o.family }) });
      if (res.ok) await readNdjson(res, () => {});
    }
    setBulk(null);
    const d = await fetch(`/api/openings?username=${encodeURIComponent(username)}`).then((r) => r.json());
    setFavs(d.openings ?? []);
  };
  const unscanned = (favs ?? []).filter((o) => !o.scanned || o.scanned.stale).length;

  const realLeaks = report?.leaks.filter((l) => !l.practical) ?? [];
  const playable = report?.leaks.filter((l) => l.practical) ?? [];

  return (
    <div className="w-full max-w-[1400px] mx-auto px-4 py-6 space-y-6">
      <header className="flex flex-wrap items-end gap-4 animate-[fadeUp_400ms_ease-out_both]">
        <div>
          <Link href={`/player/${username}`} className="text-sm text-zinc-400 hover:text-white">← {username}</Link>
          <h1 className="font-display text-4xl font-semibold tracking-tight mt-1">Opening lab</h1>
          <p className="text-zinc-400 mt-1 max-w-2xl">
            Keep playing your favourite openings, and play them better. Built from <b className="text-zinc-200">your own games</b>: where you go wrong, the replies that hurt you, and the ideas behind your positions. Stockfish judges every move.
          </p>
        </div>
      </header>

      {/* opening picker */}
      {favs && favs.length === 0 && <p className="panel p-5 text-zinc-400">Import some games first: the lab needs at least 5 games in an opening.</p>}
      {favs && favs.length > 0 && (
        <div className="space-y-3">
          {!DEMO && (unscanned > 0 || bulk) && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <button onClick={scanAll} disabled={!!bulk || !!progress} className="px-3.5 py-1.5 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-50">
                {bulk ? `Scanning ${bulk.name} (${bulk.i}/${bulk.n})…` : `⚙ Scan all my openings (${unscanned} to go)`}
              </button>
              <span className="text-xs text-zinc-500">Scanned openings feed your improvement plan and the repertoire check on every game review.</span>
            </div>
          )}
          {(["w", "b"] as const).map((c) => favs.some((o) => o.color === c) && (
            <div key={c} className="flex flex-wrap items-center gap-2">
              <span className="w-20 text-xs uppercase tracking-[0.14em] text-zinc-500">As {sideName(c)}</span>
              {favs.filter((o) => o.color === c).map((o) => {
                const active = sel?.color === o.color && sel.family === o.family;
                const s = scorePct({ w: o.wins, d: o.draws, l: o.losses });
                return (
                  <button key={o.family} onClick={() => setSel({ color: o.color, family: o.family })}
                    className={`group text-left px-3.5 py-2 rounded-xl border transition-all ${active ? "bg-violet-500/20 border-violet-400/60 shadow-lg shadow-violet-950/50" : "bg-white/[0.03] border-white/10 hover:border-white/25 hover:-translate-y-0.5"}`}>
                    <div className="text-sm font-semibold">{o.family}</div>
                    <div className="flex items-center gap-2 text-xs text-zinc-400">
                      {o.games} games · {pct(s)}
                      {o.scanned && o.scanned.leaks > 0 && <span className="px-1.5 rounded-full bg-red-500/15 text-red-300">{o.scanned.leaks} leak{o.scanned.leaks === 1 ? "" : "s"}</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {progress && (
        <div className="panel p-5 space-y-2">
          <p className="text-sm text-zinc-300">Stockfish is checking the positions you reach most often in {sel?.family}… {progress.done}/{progress.total}</p>
          <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden"><div className="h-full bg-gradient-to-r from-violet-500 to-sky-400 transition-all" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} /></div>
          <p className="text-xs text-zinc-500">The first scan of an opening takes a few seconds per position; after that it is cached.</p>
        </div>
      )}
      {error && <p className="panel p-4 text-red-300 text-sm">{error}</p>}

      {report && (
        <div className="grid gap-8 lg:grid-cols-[minmax(300px,520px)_1fr]">
          {/* ---------- board + explorer ---------- */}
          <div ref={boardRef} className="space-y-3 lg:sticky lg:top-16 lg:self-start lg:max-h-[calc(100vh-4.5rem)] lg:overflow-y-auto [scrollbar-width:none] pb-4">
            <DrillBanner drill={drill} report={report} node={node} nr={nr} onRetry={() => drill && setDrill({ ...drill, status: "you", judged: null, note: null })} onBest={showBest} onStop={() => goTo(drill?.path ?? [])} onAgain={() => startDrill(drill?.leak ?? null)} />
            <Board
              fen={pos.fen}
              orientation={orientation}
              lastMove={pos.last}
              arrows={arrows}
              onMove={drill ? (drill.status === "you" && turn === report.color ? onDrillMove : undefined) : exploreMove}
            />
            {!drill && (
              <>
                <div className="flex items-center gap-2">
                  <button onClick={() => goTo([])} className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 text-sm">⏮ Start</button>
                  <button onClick={() => goTo(path.slice(0, -1))} disabled={!path.length} className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 text-sm disabled:opacity-30">◀ Back</button>
                  <button onClick={() => startDrill(null)} className="ml-auto btn-primary px-4 py-1.5 text-sm">▶ Drill this opening</button>
                </div>
                <p className="text-sm text-zinc-400 min-h-5">{path.length ? ln(path) : "Starting position. Click a move below or play one on the board."}</p>
                <Explorer node={node} nr={nr} report={report} onPick={(m) => goTo([...path, m])} />
              </>
            )}
          </div>

          {/* ---------- findings ---------- */}
          <div className="space-y-6 min-w-0">
            <section className="panel p-5 flex flex-wrap items-center gap-x-8 gap-y-3 animate-[fadeUp_350ms_ease-out_both]">
              <div>
                <div className="text-xs uppercase tracking-[0.14em] text-zinc-500">{report.family} as {sideName(report.color)}</div>
                <div className="font-display text-3xl font-semibold">{pct(report.score)} <span className="text-base font-sans font-normal text-zinc-400">score in {report.games} games</span></div>
              </div>
              <div className="flex h-2.5 w-48 rounded-full overflow-hidden bg-zinc-800" title={`${report.w} wins, ${report.d} draws, ${report.l} losses`}>
                <div className="bg-emerald-500" style={{ width: `${(report.w / report.games) * 100}%` }} />
                <div className="bg-zinc-500" style={{ width: `${(report.d / report.games) * 100}%` }} />
                <div className="bg-red-500" style={{ width: `${(report.l / report.games) * 100}%` }} />
              </div>
              <div className="text-sm text-zinc-400">
                <b className="text-red-300">{realLeaks.length}</b> leaks · <b className="text-amber-300">{report.trouble.length}</b> tough replies · <b className="text-emerald-300">{report.strengths.length}</b> strengths
              </div>
              {!DEMO && <button onClick={() => sel && scan(sel, true)} className="ml-auto text-xs text-zinc-500 hover:text-zinc-300" title={`Scanned ${new Date(report.createdAt).toLocaleString()} at depth ${report.depth}`}>↻ Rescan</button>}
            </section>

            <Section title="Where you go wrong" sub="Moves you play again and again that give away winning chances. Fixing the top one pays off in every game that reaches it.">
              {realLeaks.length === 0 && <p className="text-sm text-zinc-400">No costly habits found in your frequent positions. Nice: check the “playable” notes below for refinements.</p>}
              <div className="grid xl:grid-cols-2 gap-3">
                {realLeaks.slice(0, 8).map((l, i) => (
                  <LeakCard key={l.key + l.uci} leak={l} rank={i + 1} color={report.color} username={username} baseline={report.score}
                    onShow={() => goTo(l.path)} onDrill={() => startDrill(l)} />
                ))}
              </div>
            </Section>

            {report.trouble.length > 0 && (
              <Section title="Replies that give you trouble" sub="Opponent moves after which you score clearly worse than usual in this opening.">
                <div className="space-y-2">
                  {report.trouble.slice(0, 6).map((t) => <TroubleRow key={t.key} t={t} onShow={(p) => goTo(p)} />)}
                </div>
              </Section>
            )}

            {report.ideas && (
              <Section title="Know the ideas" sub={`Your typical position after ${ln(report.ideas.path)}`}>
                <Ideas report={report} onShow={() => goTo(report.ideas!.path)} />
                <div className="mt-4 rounded-xl border border-violet-400/25 bg-violet-500/[0.06] p-4 space-y-3">
                  {!report.ideas.coach && (
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="text-sm text-zinc-300 flex-1 min-w-60">Ask the coach to turn these facts, your leaks and tough replies into plans you can remember.</p>
                      <button onClick={() => askCoach()} disabled={coachBusy} className="btn-primary px-4 py-1.5 text-sm">{coachBusy ? "Thinking…" : "✦ Explain my opening"}</button>
                    </div>
                  )}
                  {coachErr && <p className="text-xs text-amber-300/90">Coach unavailable: {coachErr}</p>}
                  {report.ideas.coach && <CoachNotes coach={report.ideas.coach} onRedo={() => askCoach(true)} busy={coachBusy} />}
                </div>
              </Section>
            )}

            {playable.length > 0 && (
              <Section title="Playable, but worth knowing" sub="Small engine preferences where your results are fine. Keep playing your move; know the alternative.">
                <button onClick={() => setShowPlayable((v) => !v)} className="text-sm text-violet-300 hover:text-violet-200">{showPlayable ? "Hide" : `Show ${playable.length}`}</button>
                {showPlayable && (
                  <div className="mt-3 space-y-2">
                    {playable.map((l) => (
                      <button key={l.key + l.uci} onClick={() => goTo(l.path)} className="w-full text-left text-sm rounded-lg px-3 py-2 bg-white/[0.03] border border-white/5 hover:border-white/20">
                        <span className="text-zinc-500">{ln(l.path)}</span> <b>{l.san}</b> <span className="text-zinc-400">({l.count}×, {pct(l.scoreAfter)} score)</span>
                        <span className="text-zinc-400"> · Stockfish slightly prefers </span><b className="text-emerald-300">{l.bestSan}</b> <span className="text-zinc-500">(−{l.winLoss}%)</span>
                      </button>
                    ))}
                  </div>
                )}
              </Section>
            )}

            {report.strengths.length > 0 && (
              <Section title="What you already do well" sub="Frequent positions where you play exactly what Stockfish plays.">
                <div className="flex flex-wrap gap-2">
                  {report.strengths.map((s) => (
                    <button key={s.key} onClick={() => goTo([...s.path, { san: s.san, uci: s.uci }])}
                      className="text-sm px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-400/25 hover:border-emerald-400/60 text-emerald-100">
                      ✓ {s.san} <span className="text-emerald-300/70 text-xs">after {s.path.slice(-2).map((m) => m.san).join(" ")} · {s.count}×</span>
                    </button>
                  ))}
                </div>
              </Section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Section({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 animate-[fadeUp_400ms_ease-out_both]">
      <div>
        <h2 className="font-display text-2xl font-semibold tracking-tight">{title}</h2>
        {sub && <p className="text-sm text-zinc-400">{sub}</p>}
      </div>
      {children}
    </section>
  );
}

function VerdictBadge({ v }: { v: MoveVerdict | undefined }) {
  if (!v) return <span className="text-zinc-600 text-xs">–</span>;
  const st = CLASS_STYLE[v.classification];
  return <span className="text-xs font-semibold" style={{ color: st.color }} title={`${st.label}: −${v.winLoss}% win chance`}>{st.symbol} {v.winLoss >= 2 ? `−${v.winLoss}%` : ""}</span>;
}

function Explorer({ node, nr, report, onPick }: { node: RepNode | undefined; nr: OpeningReport["nodes"][string] | undefined; report: OpeningReport; onPick: (m: PathMove) => void }) {
  if (!node || !node.moves.length) {
    return <p className="text-sm text-zinc-500 panel p-4">No games of yours reach this position (with at least 2 games). Go back, or play on to explore.</p>;
  }
  const yours = node.toMove === report.color;
  return (
    <div className="panel p-3">
      <div className="flex items-baseline justify-between px-1 mb-2">
        <h3 className="text-xs uppercase tracking-[0.14em] text-zinc-400">{yours ? "What you play here" : "What your opponents play"}</h3>
        <span className="text-xs text-zinc-500">{node.count} games{nr ? ` · Stockfish: ${nr.best.san}` : ""}</span>
      </div>
      <div className="space-y-1">
        {node.moves.slice(0, 7).map((m) => {
          const s = scorePct(m);
          const v = nr?.verdicts.find((x) => x.uci === m.uci);
          return (
            <button key={m.uci} onClick={() => onPick({ san: m.san, uci: m.uci })}
              className="w-full grid grid-cols-[4.5rem_3.5rem_1fr_3rem_4.5rem] items-center gap-2 px-2 py-1.5 rounded-lg text-sm hover:bg-white/[0.06] transition-colors">
              <span className="font-mono font-semibold text-left">{m.san}{nr?.best.uci === m.uci && <span className="text-emerald-400 ml-1">★</span>}</span>
              <span className="text-zinc-400 text-xs text-right">{m.count}× <span className="text-zinc-600">{Math.round((m.count / node.count) * 100)}%</span></span>
              <span className="flex h-1.5 rounded-full overflow-hidden bg-zinc-800" title={`${m.w}W ${m.d}D ${m.l}L`}>
                <span className="bg-emerald-500" style={{ width: `${(m.w / m.count) * 100}%` }} />
                <span className="bg-zinc-500" style={{ width: `${(m.d / m.count) * 100}%` }} />
                <span className="bg-red-500" style={{ width: `${(m.l / m.count) * 100}%` }} />
              </span>
              <span className="text-xs text-zinc-300 text-right tabular-nums">{pct(s)}</span>
              <span className="text-right">{yours ? <VerdictBadge v={v} /> : null}</span>
            </button>
          );
        })}
      </div>
      {nr && !node.moves.some((m) => m.uci === nr.best.uci) && yours && (
        <button onClick={() => onPick({ san: nr.best.san, uci: nr.best.uci })} className="mt-2 w-full text-left text-sm px-2 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-400/25 text-emerald-100 hover:border-emerald-400/60">
          ★ {nr.best.san} <span className="text-emerald-300/70 text-xs">Stockfish&apos;s move: you have never played it here</span>
        </button>
      )}
    </div>
  );
}

function LeakCard({ leak: l, rank, color, username, baseline, onShow, onDrill }: { leak: Leak; rank: number; color: "w" | "b"; username: string; baseline: number; onShow: () => void; onDrill: () => void }) {
  const st = CLASS_STYLE[l.classification];
  return (
    <div className="panel p-4 flex gap-4 hover:border-white/15 transition-colors">
      <button onClick={onShow} className="w-28 shrink-0 rounded-lg overflow-hidden ring-1 ring-white/10 hover:ring-violet-400/60 transition" title="Show on the board">
        <MiniBoard fen={l.fen} orientation={color === "b" ? "black" : "white"} />
      </button>
      <div className="min-w-0 space-y-1.5">
        <div className="flex items-center gap-2">
          <span className="grid place-items-center w-6 h-6 rounded-full bg-red-500/20 text-red-200 text-xs font-bold">{rank}</span>
          <span className="text-xs text-zinc-500 truncate">{ln(l.path)}</span>
        </div>
        <p className="text-sm">
          You play <b className="font-mono" style={{ color: st.color }}>{l.san}{st.symbol}</b> here in <b>{l.count}</b> games ({l.share}% of the time).
          It gives up <b>{l.winLoss}%</b> win chance; Stockfish plays <b className="font-mono text-emerald-300">{l.bestSan}</b>.
        </p>
        <p className="text-xs text-zinc-500">
          Your score after {l.san}: {pct(l.scoreAfter)}
          {l.scoreAfter >= baseline ? " (your opponents rarely punish it yet; stronger ones will)" : l.scoreAfter < baseline - 8 ? " (well below your usual)" : ""}
          {" · "}Stockfish&apos;s line: {l.bestLine.slice(0, 5).join(" ")}
        </p>
        {l.trend && l.trend.faced > 0 && (
          <p className={`text-xs font-medium ${l.trend.repeated === 0 ? "text-emerald-300" : l.trend.repeated === l.trend.faced ? "text-red-300" : "text-amber-300"}`}>
            Last {l.trend.days} days: {l.trend.repeated === 0
              ? `you avoided it all ${l.trend.faced} time${l.trend.faced === 1 ? "" : "s"} 👏`
              : `you still played it ${l.trend.repeated} of ${l.trend.faced} time${l.trend.faced === 1 ? "" : "s"}`}
          </p>
        )}
        {l.history && l.history.some((m) => m.faced > 0) && <LeakHistoryChart history={l.history} san={l.san} />}
        <div className="flex flex-wrap gap-2 pt-1">
          <button onClick={onDrill} className="px-3 py-1 rounded-lg text-sm bg-violet-500 hover:bg-violet-400 font-semibold">🎯 Drill it</button>
          <button onClick={onShow} className="px-3 py-1 rounded-lg text-sm bg-white/5 border border-white/10 hover:bg-white/10">Show</button>
          {l.recent[0] && <Link href={`/review/${username}/${l.recent[0]}`} className="px-3 py-1 rounded-lg text-sm text-zinc-400 hover:text-white">Review a game →</Link>}
        </div>
      </div>
    </div>
  );
}

function TroubleRow({ t, onShow }: { t: Trouble; onShow: (p: PathMove[]) => void }) {
  return (
    <div className="panel p-3.5 flex flex-wrap items-center gap-x-4 gap-y-2">
      <button onClick={() => onShow(t.path)} className="text-left min-w-0 flex-1">
        <div className="text-xs text-zinc-500 truncate">{ln(t.path.slice(0, -1))}</div>
        <div className="text-sm">
          After <b className="font-mono text-amber-200">{t.san}</b> you score <b className="text-red-300">{pct(t.score)}</b> <span className="text-zinc-500">(vs {pct(t.baseline)} overall, {t.count} games)</span>
        </div>
        <div className="text-xs text-zinc-400 mt-0.5">
          {t.usual && t.usual.winLoss >= 5
            ? <>You usually answer <b className="font-mono">{t.usual.san}</b> (−{t.usual.winLoss}%). Stockfish: <b className="font-mono text-emerald-300">{t.bestSan}</b>.</>
            : t.usual
              ? <>Your answer <b className="font-mono">{t.usual.san}</b> is fine{t.nextSlip ? <>; the slip comes later: after {ln(t.nextSlip.path).split(" ").slice(-4).join(" ")} you play <b className="font-mono">{t.nextSlip.san}</b> (−{t.nextSlip.winLoss}%), better <b className="font-mono text-emerald-300">{t.nextSlip.bestSan}</b>.</> : ". The games are decided later, in the middlegame."}</>
              : null}
        </div>
      </button>
      <button onClick={() => onShow(t.nextSlip?.path ?? t.path)} className="px-3 py-1 rounded-lg text-sm bg-white/5 border border-white/10 hover:bg-white/10">Show</button>
    </div>
  );
}

function Ideas({ report, onShow }: { report: OpeningReport; onShow: () => void }) {
  const i = report.ideas!;
  const evalTxt = i.mate !== null ? `mate in ${Math.abs(i.mate)}` : i.evalCp !== null ? `${i.evalCp > 0 ? "+" : ""}${(i.evalCp / 100).toFixed(1)}` : "?";
  const facts: [string, string][] = [
    ["Your pawn breaks", i.breaksYou.join(", ") || "none yet"],
    ["Their pawn breaks", i.breaksThem.join(", ") || "none yet"],
    ["Half-open files", [i.halfOpenYou.length ? `yours: ${i.halfOpenYou.join(", ")}` : "", i.halfOpenThem.length ? `theirs: ${i.halfOpenThem.join(", ")}` : "", i.openFiles.length ? `open: ${i.openFiles.join(", ")}` : ""].filter(Boolean).join(" · ") || "none"],
    ["Center control", `you ${i.center.you} vs them ${i.center.them}`],
    ["Kings", `you ${i.castled.you ? "castled" : "not castled yet"}, them ${i.castled.them ? "castled" : "not castled yet"}`],
    ["Still to develop", i.undevelopedYou.length ? i.undevelopedYou.join(", ") : "all minor pieces out"],
  ];
  return (
    <div className="panel p-4 grid sm:grid-cols-[9rem_1fr] gap-4">
      <button onClick={onShow} className="rounded-lg overflow-hidden ring-1 ring-white/10 hover:ring-violet-400/60 self-start" title="Show on the board">
        <MiniBoard fen={i.fen} orientation={report.color === "b" ? "black" : "white"} />
      </button>
      <div className="space-y-2 text-sm">
        <dl className="grid grid-cols-[8.5rem_1fr] gap-x-3 gap-y-1">
          {facts.map(([k, v]) => (<Fragment key={k}><dt className="text-zinc-500">{k}</dt><dd className="text-zinc-200">{v}</dd></Fragment>))}
        </dl>
        <p className="text-zinc-300">Stockfish ({evalTxt} for White) continues: <span className="font-mono text-emerald-200">{i.enginePlan.join(" ")}</span></p>
        <p className="text-xs text-zinc-500">Facts computed by code from the position; the line is Stockfish&apos;s.</p>
      </div>
    </div>
  );
}

function CoachNotes({ coach, onRedo, busy }: { coach: NonNullable<NonNullable<OpeningReport["ideas"]>["coach"]>; onRedo: () => void; busy: boolean }) {
  return (
    <div className="space-y-3">
      <p className="font-display text-lg leading-snug text-white">{coach.summary}</p>
      <List title="Your plans" items={coach.yourPlans} tint="text-emerald-300/80" />
      <List title="What they aim for" items={coach.theirPlans} tint="text-amber-300/80" />
      <List title="Watch out (from your games and Stockfish)" items={coach.watchOut} tint="text-red-300/80" />
      <p className="text-xs text-zinc-500">
        Written by {coach.source === "gemini" ? "Gemini" : coach.source === "ollama" ? "a local model" : "Claude"} ({coach.model}) from your games, Stockfish&apos;s verdicts and computed facts.{" "}
        <button onClick={onRedo} disabled={busy} className="underline hover:text-zinc-300">{busy ? "rewriting…" : "Rewrite"}</button>
      </p>
      {coach.unverifiedMoves.length > 0 && <p className="text-xs text-amber-400/90">Removed statements that named {coach.unverifiedMoves.join(", ")}: not in your games or the engine lines, or contrary to Stockfish.</p>}
    </div>
  );
}

function DrillBanner({ drill, report, node, nr, onRetry, onBest, onStop, onAgain }: {
  drill: Drill | null; report: OpeningReport; node: RepNode | undefined; nr: OpeningReport["nodes"][string] | undefined;
  onRetry: () => void; onBest: () => void; onStop: () => void; onAgain: () => void;
}) {
  if (!drill) return null;
  const j = drill.judged;
  const good = j && (j.isBest || j.winLoss < 5);
  const usual = node?.moves[0];
  let tone = "bg-amber-400 text-zinc-950";
  let text: React.ReactNode = drill.kind === "leak"
    ? <>You usually play <b>{drill.leak?.san}</b> here. Find a better move.</>
    : <>Play your side of the {report.family} from memory.</>;
  if (drill.status === "opp") text = "Your opponent is thinking…";
  if (drill.status === "checking") text = "Stockfish is checking your move…";
  if (drill.note && drill.status === "you") text = drill.note;
  if (drill.status === "feedback" && j) {
    // After a good move the board already shows the next position, so "usual" refers to the position before it.
    const prevUsual = drill.kind === "leak" ? drill.leak?.san : undefined;
    if (good) {
      tone = "bg-emerald-500 text-zinc-950";
      text = <>✓ <b>{j.san}</b>{j.isBest ? " is Stockfish's move." : ` is fine (−${j.winLoss}%).`}{prevUsual && prevUsual !== j.san ? ` Better than your usual ${prevUsual}.` : ""}</>;
    } else {
      tone = "bg-red-500 text-white";
      const isUsual = usual?.san === j.san;
      text = <><b>{j.san}</b> {isUsual ? "is what you usually play here, but it" : ""} gives up {j.winLoss}% win chance.{drill.tries >= 2 && j.bestSan ? ` Stockfish plays ${j.bestSan}.` : " Try again."}</>;
    }
  }
  if (drill.status === "done") {
    tone = "bg-violet-500 text-white";
    text = drill.kind === "leak"
      ? (good ? <>✓ Fixed: <b>{j?.san}</b> instead of your usual {drill.leak?.san}. It will come back for review.</> : <>Stockfish&apos;s move was <b>{j?.bestSan ?? nr?.best.san}</b>. This one comes back until you get it.</>)
      : <>Drill over: {drill.good}/{drill.moves} moves engine-approved on the first try{drill.fixed ? `, ${drill.fixed} habit${drill.fixed === 1 ? "" : "s"} fixed` : ""}. {drill.note}</>;
  }
  return (
    <div className={`rounded-xl px-4 py-2.5 text-sm shadow-lg shadow-black/30 transition-colors ${tone} ${drill.status === "feedback" && !good ? "animate-[shake_380ms_ease-in-out]" : ""}`}>
      <div>{text}</div>
      <div className="flex flex-wrap gap-2 mt-2">
        {drill.status === "feedback" && !good && <button onClick={onRetry} className="px-2.5 py-1 rounded-md bg-black/20 hover:bg-black/30 font-semibold">Try again</button>}
        {drill.status === "feedback" && !good && j?.bestSan && <button onClick={onBest} className="px-2.5 py-1 rounded-md bg-black/20 hover:bg-black/30">Show Stockfish&apos;s move</button>}
        {drill.status === "done" && <button onClick={onAgain} className="px-2.5 py-1 rounded-md bg-black/20 hover:bg-black/30 font-semibold">↻ Again</button>}
        <button onClick={onStop} className="px-2.5 py-1 rounded-md bg-black/10 hover:bg-black/25 ml-auto">✕ Stop drill</button>
      </div>
    </div>
  );
}

function List({ title, items, tint }: { title: string; items: string[]; tint: string }) {
  if (!items.length) return null;
  return (
    <div>
      <h4 className={`text-xs uppercase tracking-[0.14em] mb-1 ${tint}`}>{title}</h4>
      <ul className="space-y-1 text-sm text-zinc-200 list-disc pl-5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  );
}

/** Twelve months of one habit: bar height = times you reached the position, red = played the habit, green = avoided it. */
function LeakHistoryChart({ history, san }: { history: NonNullable<Leak["history"]>; san: string }) {
  const max = Math.max(1, ...history.map((m) => m.faced));
  const name = (m: string) => new Date(`${m}-15T00:00:00Z`).toLocaleString("en", { month: "short", timeZone: "UTC" });
  return (
    <div className="pt-1">
      <div className="flex items-end gap-1 h-10" role="img" aria-label={`${san} per month over the last year`}>
        {history.map((m) => (
          <div key={m.month} className="flex-1 min-w-2 flex flex-col justify-end h-full" title={`${name(m.month)}: ${m.repeated} of ${m.faced} times you played ${san}`}>
            {m.faced === 0 ? <div className="h-px bg-white/10" /> : (
              <>
                <div className="bg-emerald-400/70 rounded-t-sm" style={{ height: `${((m.faced - m.repeated) / max) * 100}%` }} />
                <div className={`bg-red-400/80 ${m.faced === m.repeated ? "rounded-t-sm" : ""}`} style={{ height: `${(m.repeated / max) * 100}%` }} />
              </>
            )}
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[10px] text-zinc-500 mt-0.5">
        <span>{name(history[0].month)}</span>
        <span><span className="text-red-300">■</span> played {san} <span className="text-emerald-300 ml-1">■</span> avoided it</span>
        <span>{name(history[history.length - 1].month)}</span>
      </div>
    </div>
  );
}

"use client";
import { useState } from "react";
import type { CoachAnswer } from "@/lib/askCoach";
import { CLASS_STYLE, readNdjson } from "@/lib/ui";

const SOURCE: Record<string, string> = { gemini: "Gemini", ollama: "a local model on your Mac", rules: "rules (no AI)" };

// Ask the coach about the position on the board. Stockfish checks every move the question names
// before the coach answers; the move cards below each answer are the engine's verdicts, not the AI's.
export default function AskCoach({ username, id, ply, label, mover, useAI = true, onShowLine, shown, tone }: {
  username: string;
  id: string;
  ply: number; // the move about to be played in this position
  label: string; // e.g. "before 12… Bf5"
  mover: string; // "White" | "Black"
  useAI?: boolean;
  onShowLine: (uci: string[], plies: number) => void;
  shown: { uci: string; plies: number } | null; // the line on the board now, if any
  tone?: "cc"; // the chess.com-like look of the lessons pages
}) {
  const cc = tone === "cc";
  // The last entry can be waiting for the coach: the engine's verdicts arrive first (sentences empty).
  const [thread, setThread] = useState<(CoachAnswer & { pending?: boolean })[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = async (question: string) => {
    if (!question.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const history = thread.filter((t) => !t.pending).map((t) => ({ q: t.question, a: t.sentences.join(" ") }));
      const res = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, id, ply, question, history, ai: useAI }) });
      if (!res.ok) throw new Error((await res.json()).error);
      setQ("");
      const base = thread.length;
      await readNdjson(res, (m) => {
        if (m.type === "checked") {
          const pending = { question, sentences: [], source: "", model: null, dropped: 0, aiError: null, pending: true,
            checked: m.checked as CoachAnswer["checked"], illegal: m.illegal as string[] };
          setThread((t) => [...t.slice(0, base), pending]);
        }
        if (m.type === "answer") setThread((t) => [...t.slice(0, base), m.answer as CoachAnswer]);
        if (m.type === "error") setError(m.message as string);
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const suggestions = ["Why was the game move a mistake?", "What's the plan here?", "What is Stockfish's move trying to do?"];

  return (
    <section className={`${cc ? "cc-panel" : "panel"} p-4 space-y-3`}>
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className={cc ? "text-lg font-extrabold" : "font-display text-lg font-semibold"}>Ask the coach</h3>
        <span className="text-xs text-zinc-500">about the position {label} ({mover} to move)</span>
        {shown && <button onClick={() => onShowLine([], 0)} className={`ml-auto text-xs ${cc ? "text-[#81b64c]" : "text-violet-300"} hover:text-white`}>✕ back to the position</button>}
      </div>

      {thread.map((t, i) => (
        <div key={i} className="space-y-2 animate-[fadeUp_300ms_ease-out_both]">
          <p className="text-sm text-zinc-300 bg-white/[0.04] rounded-lg px-3 py-2 ml-8">{t.question}</p>
          <div className="flex gap-2">
            <span className="text-lg leading-none mt-1">🦉</span>
            <div className="space-y-2 flex-1 min-w-0">
              {t.pending
                ? <p className="text-sm text-zinc-400 animate-pulse">Stockfish has checked the moves below; the coach is writing… (the free AI can take up to a minute when it is busy)</p>
                : <p className="text-sm leading-relaxed text-zinc-100">{t.sentences.join(" ")}</p>}
              {t.illegal.length > 0 && <p className="text-xs text-amber-300">{t.illegal.join(", ")} {t.illegal.length > 1 ? "aren't legal moves" : "isn't a legal move"} in this position.</p>}
              <div className="grid gap-1.5">
                {t.checked.map((c) => {
                  const st = CLASS_STYLE[c.classification];
                  return (
                    <div key={c.uci} className="rounded-lg border border-white/10 bg-white/[0.02] px-2.5 py-1.5 text-xs">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <b className="font-mono text-sm">{c.san}</b>
                        <span style={{ color: st.color }}>{st.label}</span>
                        <span className="text-zinc-400">{c.winChance}% win chance{c.winLoss >= 1 ? `, −${Math.round(c.winLoss)} vs best` : ""}</span>
                        <span className="text-zinc-500">{[c.isPlayed && "played", c.isBest && "Stockfish's move"].filter(Boolean).join(" · ")}</span>
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {c.line.san.map((m, k) => {
                          const on = shown?.uci === c.uci && shown.plies === k + 1;
                          return (
                            <button key={k} onClick={() => onShowLine(c.line.uci, k + 1)}
                              className={`px-1.5 py-0.5 rounded-md font-mono transition-colors ${on ? (cc ? "bg-[#81b64c] text-white" : "bg-violet-500 text-white") : "bg-white/5 hover:bg-white/10"}`}>{m}</button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
              {!t.pending && <p className="text-[11px] text-zinc-500">
                Answer by {SOURCE[t.source] ?? t.source}{t.model ? ` (${t.model})` : ""}{t.cached ? ", saved from when you asked before" : ""}. Every move was checked by Stockfish first; position facts come from code.
                {t.dropped > 0 && ` ${t.dropped} sentence${t.dropped > 1 ? "s" : ""} naming unchecked moves removed.`}
                {t.aiError && <span className="block text-amber-400/80">AI coach unavailable: {t.aiError}</span>}
              </p>}
            </div>
          </div>
        </div>
      ))}

      {thread.length === 0 && (
        <div className="flex flex-wrap gap-1.5">
          {suggestions.map((s) => (
            <button key={s} disabled={busy} onClick={() => ask(s)} className="text-xs px-2.5 py-1 rounded-full bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-50">{s}</button>
          ))}
        </div>
      )}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={400} disabled={busy}
          placeholder={busy ? "Checking with Stockfish, then asking the coach…" : 'e.g. "Why not Nd5 here?"'}
          className="flex-1 min-w-0 rounded-lg bg-black/30 border border-white/10 px-3 py-2 text-sm placeholder:text-zinc-500 focus:outline-none focus:border-violet-400/50" />
        <button disabled={busy || !q.trim()} className={`${cc ? "cc-btn" : "btn-primary"} px-4 py-2 text-sm disabled:opacity-50`}>{busy ? "…" : "Ask"}</button>
      </form>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </section>
  );
}

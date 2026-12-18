"use client";
import { REFRESH_STARTED } from "./RefreshBanner";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useState } from "react";
import { readNdjson } from "@/lib/ui";
import MiniBoard from "./MiniBoard";
import { accountOf, playerKey, siteOf, SITE_NAME, type Site } from "@/lib/players";

export default function HomeClient() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [site, setSite] = useState<Site>("chesscom");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<{ demo?: boolean; players: { username: string; reviewed: number }[]; ai: { provider: string; model: string; ready: boolean }[] } | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/status").then((r) => r.json()).then((d) => { if (alive) setInfo(d); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const importGames = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) return;
    const u = playerKey(username, site);
    setBusy(true);
    setStatus(`Contacting ${SITE_NAME[site]}…`);
    const res = await fetch("/api/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: u }) });
    if (!res.ok) {
      setBusy(false);
      return setStatus((await res.json()).error);
    }
    let ok = false;
    await readNdjson(res, (m) => {
      if (m.type === "progress") setStatus(m.message as string);
      if (m.type === "done") {
        ok = true;
        if (m.refreshing) window.dispatchEvent(new Event(REFRESH_STARTED));
      }
      if (m.type === "error") setStatus(`Error: ${m.message}`);
    });
    setBusy(false);
    if (ok) router.push(`/player/${encodeURIComponent(u)}`);
  };

  const sample = async () => {
    setBusy(true);
    const r = await fetch("/api/sample", { method: "POST" }).then((x) => x.json());
    router.push(`/review/${r.username}/${r.gameId}`);
  };

  return (
    <main className="w-full max-w-6xl mx-auto px-6 pt-16 pb-24 space-y-20 overflow-x-clip">
      <section className="grid grid-cols-1 lg:grid-cols-[1.1fr_1fr] gap-14 items-center">
        <div className="space-y-7 animate-[fadeUp_500ms_ease-out_both]">
          <span className="inline-flex items-center gap-2 text-xs font-medium px-3 py-1 rounded-full border border-violet-400/30 bg-violet-500/10 text-violet-200">
            <span className="w-1.5 h-1.5 rounded-full bg-violet-400 animate-pulse" /> Game review that knows your habits
          </span>
          <h1 className="font-display text-5xl sm:text-6xl font-semibold tracking-tight leading-[1.05]">
            Find the moves <span className="text-gradient italic">you keep missing.</span>
          </h1>
          <p className="text-lg text-zinc-300 leading-relaxed max-w-xl">
            Game review that explains <i>why</i>, not just <i>what</i>. Stockfish finds the moves, code checks the facts,
            and your coach turns them into lessons built around how <b className="text-white">you</b> play.
          </p>
          {info?.demo ? (
            <div className="space-y-3 max-w-xl">
              <div className="flex flex-wrap gap-2">
                {info.players.filter((p) => p.username !== "sample_player").map((p) => (
                  <Link key={p.username} href={`/player/${encodeURIComponent(p.username)}`} className="btn-primary px-5 py-2.5">
                    Explore {accountOf(p.username)}&apos;s blindspots →
                  </Link>
                ))}
                <button onClick={sample} disabled={busy} className="px-4 py-2.5 rounded-lg panel hover:border-violet-400/40 transition-colors">Try a key moment</button>
              </div>
              <p className="text-sm text-zinc-500">
                This online demo uses {info.players.filter((p) => p.username !== "sample_player").map((p) => accountOf(p.username)).join(", ") || "a"}&apos;s
                recent public chess.com games, already reviewed (opponents anonymised). To review your own games,{" "}
                <a href="https://github.com/DaniyalAA1/blindspot#run-it" className="text-violet-300 hover:text-violet-200 underline underline-offset-4 decoration-violet-500/50">run Blindspot on your machine</a>.
              </p>
            </div>
          ) : (<>
          <form onSubmit={importGames} className="flex gap-2 p-1.5 rounded-xl panel max-w-xl focus-within:ring-2 focus-within:ring-violet-500/50 transition-shadow">
            <div className="flex self-center rounded-lg bg-white/5 p-0.5 text-xs font-semibold" role="radiogroup" aria-label="Site">
              {(["chesscom", "lichess"] as Site[]).map((s) => (
                <button key={s} type="button" role="radio" aria-checked={site === s} onClick={() => setSite(s)}
                  className={`px-2.5 py-1.5 rounded-md transition-colors ${site === s ? "bg-violet-500 text-white" : "text-zinc-400 hover:text-white"}`}>{SITE_NAME[s]}</button>
              ))}
            </div>
            <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder={`Your ${SITE_NAME[site]} username`}
              className="flex-1 min-w-0 bg-transparent px-2 py-2 outline-none placeholder:text-zinc-500" />
            <button disabled={busy} className="btn-primary px-5 py-2">{busy ? "Importing…" : "Import my games"}</button>
          </form>
          {status && <p className="text-sm text-zinc-400 animate-pulse">{status}</p>}
          <p className="text-sm text-zinc-500">
            Imports your full public game history from chess.com or Lichess. Everything stays on your machine in <code className="text-zinc-400">./data</code>.{" "}
            <button onClick={sample} disabled={busy} className="text-violet-300 hover:text-violet-200 underline underline-offset-4 decoration-violet-500/50">Try a sample Vienna game →</button>
          </p>
          </>)}

          {!info?.demo && !!info?.players.filter((p) => p.username !== "sample_player").length && (
            <div className="space-y-2.5">
              <h2 className="text-xs uppercase tracking-[0.14em] text-zinc-500">Continue</h2>
              <div className="flex flex-wrap gap-2">
                {info.players.filter((p) => p.username !== "sample_player").map((p) => (
                  <Link key={p.username} href={`/player/${encodeURIComponent(p.username)}`}
                    className="group flex items-center gap-3 pl-1.5 pr-4 py-1.5 rounded-xl panel hover:border-violet-400/40 hover:-translate-y-0.5 transition-all">
                    <span className="grid place-items-center w-9 h-9 rounded-lg bg-gradient-to-br from-violet-600/70 to-sky-600/70 font-display font-semibold uppercase">{accountOf(p.username)[0]}</span>
                    <span>
                      <span className="block font-semibold leading-tight">{accountOf(p.username)}</span>
                      <span className="block text-xs text-zinc-500">{SITE_NAME[siteOf(p.username)]} · {p.reviewed} reviewed</span>
                    </span>
                    <span className="ml-2 text-zinc-500 group-hover:text-violet-300 group-hover:translate-x-0.5 transition-all">→</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>

        <HeroBoard />
      </section>

      <section className="grid sm:grid-cols-3 gap-4">
        {[
          { icon: "⚙", title: "Stockfish decides", text: "Every position at depth 16 with three candidate lines. The engine alone judges what is good.", tint: "from-sky-500/20" },
          { icon: "✓", title: "Code checks the facts", text: "Hanging pieces, pins, forks, pawn structure and king safety are computed, never guessed.", tint: "from-emerald-500/20" },
          { icon: "✦", title: "Your coach explains", text: "A free AI coach turns those facts into a lesson about your own recurring patterns.", tint: "from-violet-500/20" },
        ].map((f, i) => (
          <div key={f.title} className="panel p-5 relative overflow-hidden animate-[fadeUp_500ms_ease-out_both]" style={{ animationDelay: `${150 + i * 90}ms` }}>
            <div className={`absolute -top-10 -right-10 w-32 h-32 rounded-full bg-gradient-to-br ${f.tint} to-transparent blur-2xl`} />
            <span className="grid place-items-center w-9 h-9 rounded-lg bg-white/5 border border-white/10 text-lg mb-3">{f.icon}</span>
            <h3 className="font-semibold">{f.title}</h3>
            <p className="text-sm text-zinc-400 mt-1 leading-relaxed">{f.text}</p>
          </div>
        ))}
      </section>

      {info && (
        <p className="text-xs text-zinc-500 text-center">
          AI coach:{" "}
          {info.ai.length === 0 ? "off (rules-based explanations)" : info.ai.map((a, i) => (
            <span key={a.provider}>
              {i > 0 && " → "}
              <span className={a.ready ? "text-emerald-400" : "text-amber-400"}>●</span>{" "}
              {a.provider === "gemini" ? "Gemini free tier" : a.provider === "ollama" ? `local model (${a.model}${a.ready ? "" : ", not running"})` : "Claude"}
            </span>
          ))}
          {info.ai.length > 0 && " → rules"}
        </p>
      )}
    </main>
  );
}

// Vienna Gambit, 3...d5 4.fxe5 Nxe4. Decorative, but the callouts are real: Stockfish (depth 16) scores
// 5.Bd3 at -1.9 and 5.Nf3 at -0.2.
const HERO_FEN = "rnbqkb1r/ppp2ppp/8/3pP3/4n3/2N5/PPPP2PP/R1BQKBNR w KQkq - 0 5";

function HeroBoard() {
  return (
    <div className="relative mx-auto w-full max-w-[440px] animate-[fadeUp_600ms_120ms_ease-out_both]">
      <div className="absolute -inset-8 rounded-[2rem] bg-gradient-to-br from-violet-600/30 via-sky-500/10 to-emerald-500/20 blur-3xl" />
      <div className="relative panel p-3 rotate-[-2deg]">
        <MiniBoard fen={HERO_FEN} className="rounded-lg" />
      </div>
      <div className="absolute -left-6 top-10 panel px-3 py-2 text-sm animate-[floaty_6s_ease-in-out_infinite]" style={{ ["--r" as string]: "-3deg" }}>
        <span className="font-bold text-orange-400 mr-1">?</span> 5.Bd3 <span className="text-zinc-500 ml-1">−15%</span>
      </div>
      <div className="absolute -right-5 top-1/2 panel px-3 py-2 text-sm animate-[floaty_7s_1s_ease-in-out_infinite]" style={{ ["--r" as string]: "3deg" }}>
        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 block">Best</span>
        5.Nf3 <span className="text-zinc-400">−0.2 vs −1.9</span>
      </div>
      <div className="absolute left-6 -bottom-6 panel px-3 py-2 text-sm flex items-center gap-2 animate-[floaty_8s_500ms_ease-in-out_infinite]" style={{ ["--r" as string]: "-1deg" }}>
        <span className="w-2 h-2 rounded-full bg-violet-400" /> Your pattern: <b>king safety</b> <span className="text-zinc-500">×7</span>
      </div>
    </div>
  );
}

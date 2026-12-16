"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { readNdjson } from "@/lib/ui";

export default function HomeClient() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const importGames = async (e: React.FormEvent) => {
    e.preventDefault();
    const u = username.trim().toLowerCase();
    if (!u) return;
    setBusy(true);
    setStatus("Contacting chess.com…");
    const res = await fetch("/api/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: u }) });
    if (!res.ok) {
      setBusy(false);
      return setStatus((await res.json()).error);
    }
    let ok = false;
    await readNdjson(res, (m) => {
      if (m.type === "progress") setStatus(m.message as string);
      if (m.type === "done") ok = true;
      if (m.type === "error") setStatus(`Error: ${m.message}`);
    });
    setBusy(false);
    if (ok) router.push(`/player/${u}`);
  };

  const sample = async () => {
    setBusy(true);
    const r = await fetch("/api/sample", { method: "POST" }).then((x) => x.json());
    router.push(`/review/${r.username}/${r.gameId}`);
  };

  return (
    <main className="w-full max-w-2xl mx-auto px-6 py-24 space-y-8">
      <div className="space-y-3">
        <h1 className="text-5xl font-bold tracking-tight">Blindspot</h1>
        <p className="text-lg text-zinc-300">
          Game review that explains <i>why</i>, not just <i>what</i>. Stockfish finds the moves, code checks the facts,
          and your coach turns them into lessons built around how <b>you</b> play.
        </p>
      </div>
      <form onSubmit={importGames} className="flex gap-2">
        <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="chess.com username"
          className="flex-1 rounded bg-zinc-900 border border-zinc-700 px-3 py-2 outline-none focus:border-sky-500" />
        <button disabled={busy} className="px-4 py-2 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-50">Import my games</button>
      </form>
      {status && <p className="text-sm text-zinc-400">{status}</p>}
      <p className="text-sm text-zinc-500">
        Imports your full public game history (PGN + clock times) from chess.com. Everything is stored locally in <code>./data</code>.{" "}
        <button onClick={sample} disabled={busy} className="text-sky-400 underline">Or try a sample Vienna game</button>.
      </p>
    </main>
  );
}

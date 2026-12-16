// Maia: a neural network trained on human games that predicts the move a player of a given rating
// would play. It runs inside Lc0 (engines/bin/lc0) with the Maia weights in engines/maia/.
// Maia never decides what is good (Stockfish does); it only tells how *human* a move is:
// "how often would a 1100 player find this?" Server only. If the engine is missing, Maia is off.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { Chess } from "chess.js";

export const MAIA_RATINGS = [1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900];
const ROOT = process.cwd();
const LC0 = process.env.BLINDSPOT_LC0 ?? path.join(ROOT, "engines", "bin", "lc0");
const weights = (r: number) => path.join(ROOT, "engines", "maia", `maia-${r}.pb.gz`);

/** The Maia model closest to a rating (Maia 1 covers 1100-1900). */
export function maiaRating(rating: number): number {
  const r = Math.round(rating / 100) * 100;
  return Math.min(1900, Math.max(1100, r));
}

export function maiaAvailable(rating = 1100): boolean {
  return existsSync(LC0) && existsSync(weights(maiaRating(rating)));
}

/** Lc0 prints castling as king-takes-rook (e1h1); Blindspot uses the standard e1g1. */
export function normalizeCastle(fen: string, uci: string): string {
  const castles: Record<string, string> = { e1h1: "e1g1", e1a1: "e1c1", e8h8: "e8g8", e8a8: "e8c8" };
  const to = castles[uci.slice(0, 4)];
  if (!to) return uci;
  const p = new Chess(fen).get(uci.slice(0, 2) as "e1");
  return p?.type === "k" ? to : uci;
}

/** Parses Lc0's verbose move stats into move -> probability (0..1). */
export function parsePolicy(fen: string, lines: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of lines) {
    const m = /^info string ([a-h][1-8][a-h][1-8][qrbn]?)\s.*\(P:\s*([\d.]+)%\)/.exec(l);
    if (m) out[normalizeCastle(fen, m[1])] = Number(m[2]) / 100;
  }
  return out;
}

interface Job { fen: string; resolve: (p: Record<string, number>) => void; reject: (e: Error) => void }
class MaiaProcess {
  private proc: ChildProcessWithoutNullStreams;
  private queue: Job[] = [];
  private current: Job | null = null;
  private lines: string[] = [];
  private ready: Promise<void>;
  constructor(rating: number) {
    this.proc = spawn(LC0, [`--weights=${weights(rating)}`, "--backend=blas", "--threads=1"], { stdio: "pipe" });
    const rl = createInterface({ input: this.proc.stdout });
    let onReady: () => void = () => {};
    this.ready = new Promise((r) => (onReady = r));
    rl.on("line", (line) => {
      if (line === "readyok") return onReady();
      if (!this.current) return;
      if (line.startsWith("info string")) this.lines.push(line);
      else if (line.startsWith("bestmove")) {
        const job = this.current;
        this.current = null;
        job.resolve(parsePolicy(job.fen, this.lines));
        this.next();
      }
    });
    this.proc.on("exit", () => {
      for (const j of [this.current, ...this.queue]) j?.reject(new Error("Maia stopped"));
      this.current = null;
      this.queue = [];
      procs.delete(rating);
    });
    this.proc.stdin.write("uci\nsetoption name VerboseMoveStats value true\nisready\n");
  }
  policy(fen: string): Promise<Record<string, number>> {
    return new Promise((resolve, reject) => {
      this.queue.push({ fen, resolve, reject });
      void this.ready.then(() => this.next());
    });
  }
  private next() {
    if (this.current || !this.queue.length) return;
    this.current = this.queue.shift()!;
    this.lines = [];
    this.proc.stdin.write(`position fen ${this.current.fen}\ngo nodes 1\n`);
  }
}

// One process per model, kept across hot reloads in development.
const g = globalThis as unknown as { __maia?: Map<number, MaiaProcess> };
const procs = (g.__maia ??= new Map<number, MaiaProcess>());

/** How likely a player of this rating is to play each move here (moves under 0.5% dropped). */
export async function maiaPolicy(fen: string, rating: number): Promise<Record<string, number>> {
  const r = maiaRating(rating);
  let p = procs.get(r);
  if (!p) {
    p = new MaiaProcess(r);
    procs.set(r, p);
  }
  const all = await p.policy(fen);
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v >= 0.005).map(([k, v]) => [k, Math.round(v * 1000) / 1000]));
}

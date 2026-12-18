// Server-side Stockfish 19 (WASM, run under Node in child processes).
// A small pool lets us analyze several positions of a game in parallel.
import { DEMO } from "./demo";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { Chess } from "chess.js";
import type { EngineLine, PositionEval } from "./types";

// The demo server uses the lite build (1.8 MB of WASM instead of 99 MB): still far stronger than any
// human, and it keeps the serverless bundle small. Locally the full NNUE build reviews games.
const ENGINE_FILE = path.join(process.cwd(), "node_modules", "stockfish", "bin", DEMO ? "stockfish-19-lite-single.js" : "stockfish-19-single.js");
export const ENGINE_NAME = DEMO ? "Stockfish 19 lite (NNUE, WASM)" : "Stockfish 19 (NNUE, WASM)";

class Engine {
  private proc: ChildProcessWithoutNullStreams;
  private buf = "";
  private listener: ((line: string) => void) | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  readonly ready: Promise<void>;

  constructor() {
    this.proc = spawn(process.execPath, [ENGINE_FILE], { stdio: "pipe" });
    this.proc.stdout.setEncoding("utf8");
    this.proc.stdout.on("data", (chunk: string) => {
      this.buf += chunk;
      const lines = this.buf.split("\n");
      this.buf = lines.pop() ?? "";
      for (const l of lines) this.listener?.(l.trim());
    });
    this.proc.on("exit", () => { pool.splice(pool.indexOf(this), 1); waiting.busy.delete(this); });
    this.ready = this.waitFor("readyok", ["uci", "setoption name Hash value 64", "isready"]);
  }

  private send(cmd: string) {
    this.proc.stdin.write(cmd + "\n");
  }

  private waitFor(token: string, cmds: string[], onLine?: (l: string) => void): Promise<void> {
    return new Promise((resolve) => {
      this.listener = (l) => {
        onLine?.(l);
        if (l.startsWith(token)) {
          this.listener = null;
          resolve();
        }
      };
      for (const c of cmds) this.send(c);
    });
  }

  /** Serialize jobs per process. */
  run<T>(job: () => Promise<T>): Promise<T> {
    const next = this.queue.then(job, job);
    this.queue = next.catch(() => undefined);
    return next;
  }

  analyse(fen: string, depth: number, multipv: number): Promise<PositionEval> {
    return this.run(async () => {
      await this.ready;
      const byPv = new Map<number, { depth: number; cp: number | null; mate: number | null; pv: string[] }>();
      await this.waitFor(
        "bestmove",
        [`setoption name MultiPV value ${multipv}`, `position fen ${fen}`, `go depth ${depth}`],
        (l) => {
          if (!l.startsWith("info") || !l.includes(" pv ")) return;
          const d = Number(/ depth (\d+)/.exec(l)?.[1]);
          const k = Number(/ multipv (\d+)/.exec(l)?.[1] ?? 1);
          const cp = / score cp (-?\d+)/.exec(l);
          const mate = / score mate (-?\d+)/.exec(l);
          if (/ (lowerbound|upperbound)/.test(l)) return;
          const pv = l.split(" pv ")[1].split(" ");
          byPv.set(k, { depth: d, cp: cp ? Number(cp[1]) : null, mate: mate ? Number(mate[1]) : null, pv });
        },
      );
      const whiteToMove = fen.split(" ")[1] === "w";
      const sign = whiteToMove ? 1 : -1;
      const lines: EngineLine[] = [...byPv.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, v]) => ({
          uci: v.pv,
          san: uciToSan(fen, v.pv),
          cp: v.cp === null ? null : v.cp * sign,
          mate: v.mate === null ? null : v.mate * sign,
        }));
      return { fen, depth, lines };
    });
  }
}

// Survive Next.js dev hot reloads without leaking engine processes.
const g = globalThis as unknown as { __blindspotPool?: Engine[]; __blindspotWaiting?: Waiting };
const pool: Engine[] = (g.__blindspotPool ??= []);
const POOL_SIZE = DEMO ? 1 : Math.max(1, Math.min(4, os.cpus().length - 2)); // one engine on a small demo server

// The pool hands each search to the next free engine, and anything someone is waiting for on a page
// goes before background work (the whole-history review, the refresh after an import). Searches
// already running are never interrupted; a page waits at most for one background search per engine.
type Job = (engine: Engine) => void;
type Waiting = { now: Job[]; background: Job[]; busy: Set<Engine> };
const waiting: Waiting = (g.__blindspotWaiting ??= { now: [], background: [], busy: new Set() });

function pump() {
  while (pool.length < POOL_SIZE) pool.push(new Engine());
  for (const engine of pool) {
    if (waiting.busy.has(engine)) continue;
    const job = waiting.now.shift() ?? waiting.background.shift();
    if (!job) return;
    waiting.busy.add(engine);
    job(engine);
  }
}

function schedule(fen: string, depth: number, multipv: number, background: boolean): Promise<PositionEval> {
  return new Promise((resolve, reject) => {
    const job: Job = (engine) => {
      engine.analyse(fen, depth, multipv).then(resolve, reject).finally(() => {
        waiting.busy.delete(engine);
        pump();
      });
    };
    (background ? waiting.background : waiting.now).push(job);
    pump();
  });
}

/** Analyse a position. `background` work waits behind anything a page is waiting for. */
export function analysePosition(fen: string, depth = 16, multipv = 3, opts: { background?: boolean } = {}): Promise<PositionEval> {
  const chess = new Chess(fen);
  if (chess.isGameOver()) {
    // No moves to search: score terminal positions directly.
    const mated = chess.isCheckmate();
    const whiteToMove = chess.turn() === "w";
    return Promise.resolve({
      fen,
      depth,
      // Checkmate is scored as a huge cp value so win% math stays simple.
      lines: [{ uci: [], san: [], cp: mated ? (whiteToMove ? -10000 : 10000) : 0, mate: null }],
    });
  }
  return schedule(fen, depth, multipv, !!opts.background);
}

export function uciToSan(fen: string, uci: string[]): string[] {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (const m of uci) {
    try {
      const mv = chess.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
      out.push(mv.san);
    } catch {
      break;
    }
  }
  return out;
}

export const POOL = { size: POOL_SIZE };

"use client";
// Blindspot's board: pieces glide with a spring, captured pieces fly into a tray,
// arrows and tactic lines (pins, skewers, forks) are drawn on top, and when
// `onMove` is given the side to move can be played by click or drag.
import { Chess, type Square } from "chess.js";
import { defaultPieces } from "react-chessboard";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Tactic } from "@/lib/facts";
import { ARROW_COLOR } from "@/lib/ui";

export interface BoardArrow {
  from: string;
  to: string;
  color: string;
}

export interface BoardBadge {
  square: string;
  symbol: string;
  color: string;
}

interface Placed {
  id: number;
  type: string; // "wP", "bK", ...
  square: string;
  fresh?: boolean; // appeared without a matching piece: fade in
}

interface Ghost {
  id: number;
  type: string;
  square: string;
}

const FILES = "abcdefgh";
const START: Record<string, number> = { P: 8, N: 2, B: 2, R: 2, Q: 1 };
const VALUE: Record<string, number> = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };
const TRAY_ORDER = ["Q", "R", "B", "N", "P"];

let nextId = 1;

function parse(fen: string): { type: string; square: string }[] {
  const out: { type: string; square: string }[] = [];
  const rows = fen.split(" ")[0].split("/");
  rows.forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) f += Number(ch);
      else {
        const color = ch === ch.toUpperCase() ? "w" : "b";
        out.push({ type: color + ch.toUpperCase(), square: `${FILES[f]}${8 - i}` });
        f++;
      }
    }
  });
  return out;
}

const dist = (a: string, b: string) => Math.abs(FILES.indexOf(a[0]) - FILES.indexOf(b[0])) + Math.abs(Number(a[1]) - Number(b[1]));

/** Keep piece identities across positions so moves animate and captures can fly away. */
function diff(prev: Placed[], fen: string): { pieces: Placed[]; vanished: Placed[] } {
  const next = parse(fen);
  const used = new Set<number>();
  const result: (Placed | null)[] = next.map(() => null);
  // 1. Same piece, same square.
  next.forEach((n, i) => {
    const p = prev.find((q) => !used.has(q.id) && q.type === n.type && q.square === n.square);
    if (p) {
      used.add(p.id);
      result[i] = { id: p.id, type: n.type, square: n.square };
    }
  });
  // 2. Same piece type, nearest leftover: these are the moves.
  const pairs: { i: number; p: Placed; d: number }[] = [];
  next.forEach((n, i) => {
    if (result[i]) return;
    for (const p of prev) if (!used.has(p.id) && p.type === n.type) pairs.push({ i, p, d: dist(p.square, n.square) });
  });
  pairs.sort((a, b) => a.d - b.d);
  for (const { i, p } of pairs) {
    if (result[i] || used.has(p.id)) continue;
    used.add(p.id);
    result[i] = { id: p.id, type: next[i].type, square: next[i].square };
  }
  // 3. Promotion: a new piece on the last rank takes over a vanished pawn of its color.
  next.forEach((n, i) => {
    if (result[i] || !/[18]/.test(n.square[1]) || n.type[1] === "P") return;
    const pawn = prev.find((p) => !used.has(p.id) && p.type === n.type[0] + "P" && dist(p.square, n.square) <= 2);
    if (pawn) {
      used.add(pawn.id);
      result[i] = { id: pawn.id, type: n.type, square: n.square };
    }
  });
  const pieces = result.map((r, i) => r ?? { id: nextId++, type: next[i].type, square: next[i].square, fresh: prev.length > 0 });
  const vanished = prev.filter((p) => !used.has(p.id));
  return { pieces, vanished };
}

/** Pieces each side has captured, from the material missing on the board. */
function capturedBy(fen: string) {
  const counts: Record<string, number> = {};
  for (const p of parse(fen)) counts[p.type] = (counts[p.type] ?? 0) + 1;
  const missing = (color: "w" | "b") =>
    TRAY_ORDER.flatMap((t) => Array.from({ length: Math.max(0, START[t] - (counts[color + t] ?? 0)) }, () => color + t));
  const material = (color: "w" | "b") => Object.entries(counts).reduce((s, [t, n]) => s + (t[0] === color ? VALUE[t[1]] * n : 0), 0);
  // White's tray holds the black pieces White captured, and vice versa.
  return { w: missing("b"), b: missing("w"), diff: material("w") - material("b") };
}

export default function Board({
  fen,
  orientation,
  arrows = [],
  highlights = [],
  lastMove = null,
  lastMoveColor = "rgba(250, 204, 21, 0.42)",
  tactics = [],
  badge = null,
  onMove,
  hint = null,
  topLabel,
  bottomLabel,
}: {
  fen: string;
  orientation: "white" | "black";
  arrows?: BoardArrow[];
  highlights?: string[];
  lastMove?: { from: string; to: string } | null;
  lastMoveColor?: string;
  tactics?: Tactic[];
  badge?: BoardBadge | null;
  /** When set, the side to move can play; return false to reject the move. */
  onMove?: (from: string, to: string, promotion?: string) => boolean | void;
  hint?: string | null; // square to pulse, e.g. the piece to move
  topLabel?: React.ReactNode;
  bottomLabel?: React.ReactNode;
}) {
  const [state, setState] = useState(() => ({ fen, pieces: diff([], fen).pieces, ghosts: [] as Ghost[] }));
  if (state.fen !== fen) {
    // Adjust state during render (React's pattern for derived state).
    const { pieces, vanished } = diff(state.pieces, fen);
    setState({ fen, pieces, ghosts: [...state.ghosts, ...vanished.map((v) => ({ id: v.id, type: v.type, square: v.square }))] });
  }
  const removeGhost = (id: number) => setState((s) => ({ ...s, ghosts: s.ghosts.filter((g) => g.id !== id) }));

  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ square: string; dx: number; dy: number; x0: number; y0: number } | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const trayRefs = { w: useRef<HTMLDivElement>(null), b: useRef<HTMLDivElement>(null) };

  const flip = orientation === "black";
  const xy = (square: string) => {
    const f = FILES.indexOf(square[0]);
    const r = Number(square[1]) - 1;
    return flip ? { x: 7 - f, y: r } : { x: f, y: 7 - r };
  };

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return null;
    }
  }, [fen]);
  const turn = chess?.turn();
  const legalFrom = (sq: string) => (onMove && chess ? chess.moves({ square: sq as Square, verbose: true }) : []);
  const targets = selected ? legalFrom(selected).map((m) => m.to) : [];
  const captured = capturedBy(fen);
  const bottomColor = flip ? "b" : "w";
  const topColor = flip ? "w" : "b";

  const squareAt = (clientX: number, clientY: number): string | null => {
    const el = boardRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const x = Math.floor(((clientX - r.left) / r.width) * 8);
    const y = Math.floor(((clientY - r.top) / r.height) * 8);
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    return flip ? `${FILES[7 - x]}${y + 1}` : `${FILES[x]}${8 - y}`;
  };

  const tryMove = (from: string, to: string) => {
    const legal = legalFrom(from).find((m) => m.to === to);
    if (!legal || !onMove) return false;
    const ok = onMove(from, to, legal.promotion ? "q" : undefined);
    setSelected(null);
    return ok !== false;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!onMove || !chess) return;
    const sq = squareAt(e.clientX, e.clientY);
    if (!sq) return;
    if (selected && targets.includes(sq as Square)) {
      tryMove(selected, sq);
      return;
    }
    const p = chess.get(sq as Square);
    if (p && p.color === turn) {
      setSelected(sq);
      setDrag({ square: sq, dx: 0, dy: 0, x0: e.clientX, y0: e.clientY });
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    } else setSelected(null);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (drag) setDrag({ ...drag, dx: e.clientX - drag.x0, dy: e.clientY - drag.y0 });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (!drag) return;
    const sq = squareAt(e.clientX, e.clientY);
    const moved = Math.hypot(drag.dx, drag.dy) > 6;
    setDrag(null);
    if (sq && sq !== drag.square && moved) tryMove(drag.square, sq);
  };

  const squares = [];
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const f = flip ? 7 - x : x;
      const r = flip ? y + 1 : 8 - y;
      const name = `${FILES[f]}${r}`;
      const dark = (f + r) % 2 === 1;
      const styles: React.CSSProperties = { background: dark ? "var(--sq-dark)" : "var(--sq-light)" };
      const overlays: string[] = [];
      if (lastMove && (lastMove.from === name || lastMove.to === name)) overlays.push(lastMoveColor);
      if (selected === name) overlays.push("rgba(56, 189, 248, 0.5)");
      squares.push(
        <div key={name} className="relative" style={styles}>
          {overlays.map((c, i) => <div key={i} className="absolute inset-0" style={{ background: c }} />)}
          {highlights.includes(name) && <div className="absolute inset-0 shadow-[inset_0_0_0_4px_rgba(56,189,248,0.9)]" />}
          {hint === name && <div className="absolute inset-0 animate-pulse shadow-[inset_0_0_0_4px_rgba(250,204,21,0.95)]" />}
          {targets.includes(name as Square) && (
            chess?.get(name as Square)
              ? <div className="absolute inset-0 rounded-full shadow-[inset_0_0_0_5px_rgba(15,23,42,0.35)]" />
              : <div className="absolute left-1/2 top-1/2 w-[28%] h-[28%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-slate-900/30" />
          )}
          {x === 0 && <span className={`absolute left-0.5 top-0 text-[10px] font-semibold ${dark ? "text-[var(--sq-light)]" : "text-[var(--sq-dark)]"}`}>{r}</span>}
          {y === 7 && <span className={`absolute right-0.5 bottom-0 text-[10px] font-semibold ${dark ? "text-[var(--sq-light)]" : "text-[var(--sq-dark)]"}`}>{FILES[f]}</span>}
        </div>,
      );
    }

  return (
    <div ref={wrapRef} className="relative select-none">
      <Tray refEl={trayRefs[topColor]} pieces={captured[topColor]} plus={topColor === "w" ? captured.diff : -captured.diff} label={topLabel} />
      <div
        ref={boardRef}
        className={`relative aspect-square w-full rounded-lg overflow-hidden ring-1 ring-white/10 shadow-[0_24px_60px_-18px_rgba(0,0,0,0.8),0_0_0_6px_rgba(255,255,255,0.03)] touch-none ${onMove ? "cursor-pointer" : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        <div className="absolute inset-0 grid grid-cols-8 grid-rows-8">{squares}</div>

        {/* pieces */}
        {state.pieces.map((p) => {
          const { x, y } = xy(p.square);
          const dragging = drag?.square === p.square;
          const render = defaultPieces[p.type];
          return (
            <div
              key={p.id}
              className={`absolute w-[12.5%] h-[12.5%] pointer-events-none ${p.fresh ? "animate-[pieceIn_260ms_ease-out]" : ""}`}
              style={{
                left: 0,
                top: 0,
                transform: dragging
                  ? `translate(calc(${x * 100}% + ${drag.dx}px), calc(${y * 100}% + ${drag.dy}px)) scale(1.12)`
                  : `translate(${x * 100}%, ${y * 100}%)`,
                transition: dragging ? "none" : "transform 430ms cubic-bezier(0.34, 1.45, 0.55, 1)",
                zIndex: dragging ? 30 : 10,
                filter: dragging ? "drop-shadow(0 8px 10px rgba(0,0,0,0.45))" : undefined,
              }}
            >
              {render?.({ svgStyle: { width: "100%", height: "100%" } })}
            </div>
          );
        })}

        {/* arrows, tactic lines, badge */}
        <Overlay arrows={arrows} tactics={tactics} badge={badge} xy={xy} />
      </div>
      <Tray refEl={trayRefs[bottomColor]} pieces={captured[bottomColor]} plus={bottomColor === "w" ? captured.diff : -captured.diff} label={bottomLabel} />

      {state.ghosts.map((g) => (
        <FlyingPiece key={g.id} ghost={g} boardRef={boardRef} wrapRef={wrapRef}
          trayRef={trayRefs[g.type[0] === "w" ? "b" : "w"]} xy={xy} onDone={() => removeGhost(g.id)} />
      ))}
    </div>
  );
}

function Tray({ refEl, pieces, plus, label }: { refEl: React.RefObject<HTMLDivElement | null>; pieces: string[]; plus: number; label?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 h-8 my-1">
      <div className="min-w-0 flex-1 text-sm">{label}</div>
      <div ref={refEl} className={`flex items-center h-6 shrink-0 rounded-md px-1 ${pieces.length ? "bg-zinc-300/80 ring-1 ring-white/20" : ""}`}>
        {pieces.map((t, i) => (
          // Key by type and occurrence so existing pieces keep their element when a new one joins.
          <div key={`${t}-${pieces.slice(0, i).filter((x) => x === t).length}`} className="w-5 h-5 -ml-1 first:ml-0 animate-[trayIn_300ms_520ms_both]">
            {defaultPieces[t]?.({ svgStyle: { width: "100%", height: "100%" } })}
          </div>
        ))}
        {plus > 0 && <span className="ml-1 text-xs text-zinc-950 font-bold">+{plus}</span>}
      </div>
    </div>
  );
}

/** A captured piece flying from its square into the capturer's tray. */
function FlyingPiece({
  ghost, boardRef, wrapRef, trayRef, xy, onDone,
}: {
  ghost: Ghost;
  boardRef: React.RefObject<HTMLDivElement | null>;
  wrapRef: React.RefObject<HTMLDivElement | null>;
  trayRef: React.RefObject<HTMLDivElement | null>;
  xy: (s: string) => { x: number; y: number };
  onDone: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const board = boardRef.current?.getBoundingClientRect();
    const wrap = wrapRef.current?.getBoundingClientRect();
    const tray = trayRef.current?.getBoundingClientRect();
    if (!el || !board || !wrap || !tray) return onDone();
    const size = board.width / 8;
    const { x, y } = xy(ghost.square);
    const sx = board.left - wrap.left + x * size;
    const sy = board.top - wrap.top + y * size;
    const ex = tray.right - wrap.left - size * 0.15;
    const ey = tray.top - wrap.top + tray.height / 2 - size / 2;
    const mx = (sx + ex) / 2;
    const my = Math.min(sy, ey) - size * 0.9;
    el.style.width = el.style.height = `${size}px`;
    const anim = el.animate(
      [
        { transform: `translate(${sx}px, ${sy}px) scale(1) rotate(0deg)`, opacity: 1 },
        { transform: `translate(${sx}px, ${sy - size * 0.25}px) scale(1.18) rotate(-8deg)`, opacity: 1, offset: 0.18 },
        { transform: `translate(${mx}px, ${my}px) scale(0.85) rotate(14deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${ex}px, ${ey}px) scale(0.38) rotate(0deg)`, opacity: 0.2 },
      ],
      { duration: 720, easing: "cubic-bezier(0.45, 0, 0.25, 1)", fill: "forwards" },
    );
    anim.onfinish = onDone;
    return () => anim.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div ref={ref} className="absolute left-0 top-0 z-40 pointer-events-none drop-shadow-[0_6px_8px_rgba(0,0,0,0.5)]">
      {defaultPieces[ghost.type]?.({ svgStyle: { width: "100%", height: "100%" } })}
    </div>
  );
}

const TACTIC_COLOR = { pin: "#a855f7", skewer: "#ec4899", fork: "#f97316" } as const;

function Overlay({ arrows, tactics, badge, xy }: { arrows: BoardArrow[]; tactics: Tactic[]; badge: BoardBadge | null; xy: (s: string) => { x: number; y: number } }) {
  const c = (s: string) => {
    const { x, y } = xy(s);
    return { x: x + 0.5, y: y + 0.5 };
  };
  return (
    <svg viewBox="0 0 8 8" className="absolute inset-0 w-full h-full pointer-events-none z-20">
      <defs>
        {Object.entries(ARROW_COLOR).map(([k, col]) => (
          <marker key={k} id={`head-${k}`} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="3.2" markerHeight="3.2" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill={col} />
          </marker>
        ))}
      </defs>

      {tactics.map((t, i) => {
        const col = TACTIC_COLOR[t.kind];
        const a = c(t.attacker);
        const label = t.kind.toUpperCase();
        if (t.kind === "fork") {
          return (
            <g key={`t${i}`} className="animate-[tacticIn_500ms_ease-out_both]">
              {t.squares.map((s) => {
                const b = c(s);
                return <line key={s} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={col} strokeWidth={0.09} strokeDasharray="0.22 0.12" strokeLinecap="round" opacity={0.95} />;
              })}
              {t.squares.map((s) => {
                const b = c(s);
                return <circle key={`c${s}`} cx={b.x} cy={b.y} r={0.44} fill="none" stroke={col} strokeWidth={0.08} />;
              })}
              <circle cx={a.x} cy={a.y} r={0.44} fill="none" stroke={col} strokeWidth={0.1} />
              <TacticLabel x={a.x} y={a.y - 0.62} text={label} color={col} />
            </g>
          );
        }
        const [front, back] = t.squares.map(c);
        return (
          <g key={`t${i}`} className="animate-[tacticIn_500ms_ease-out_both]">
            <line x1={a.x} y1={a.y} x2={back.x} y2={back.y} stroke={col} strokeWidth={0.12} strokeLinecap="round" opacity={0.85} />
            <circle cx={front.x} cy={front.y} r={0.44} fill="none" stroke={col} strokeWidth={0.09} />
            <circle cx={back.x} cy={back.y} r={0.44} fill="none" stroke={col} strokeWidth={0.09} strokeDasharray="0.15 0.1" />
            <TacticLabel x={front.x} y={front.y - 0.62} text={label} color={col} />
          </g>
        );
      })}

      {arrows.map((ar, i) => {
        const a = c(ar.from);
        const b = c(ar.to);
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const shorten = 0.3;
        const bx = b.x - ((b.x - a.x) / len) * shorten;
        const by = b.y - ((b.y - a.y) / len) * shorten;
        const key = ARROW_COLOR[ar.color] ? ar.color : "blue";
        return (
          <line key={`a${i}`} x1={a.x} y1={a.y} x2={bx} y2={by} stroke={ARROW_COLOR[key]} strokeWidth={0.17} strokeLinecap="round"
            markerEnd={`url(#head-${key})`} className="animate-[arrowIn_350ms_ease-out_both]" />
        );
      })}

      {badge && (() => {
        const { x, y } = xy(badge.square);
        return (
          <g className="animate-[badgeIn_380ms_cubic-bezier(0.34,1.6,0.6,1)_both]" style={{ transformOrigin: `${x + 0.86}px ${y + 0.14}px` }}>
            <circle cx={x + 0.86} cy={y + 0.14} r={0.22} fill={badge.color} stroke="white" strokeWidth={0.04} />
            <text x={x + 0.86} y={y + 0.15} fontSize={0.22} fontWeight={800} fill="white" textAnchor="middle" dominantBaseline="middle">{badge.symbol}</text>
          </g>
        );
      })()}
    </svg>
  );
}

function TacticLabel({ x, y, text, color }: { x: number; y: number; text: string; color: string }) {
  const w = 0.17 * text.length + 0.2;
  const cx = Math.min(8 - w / 2 - 0.02, Math.max(w / 2 + 0.02, x));
  const cy = Math.max(0.2, y);
  return (
    <g>
      <rect x={cx - w / 2} y={cy - 0.16} width={w} height={0.32} rx={0.1} fill={color} />
      <text x={cx} y={cy + 0.01} fontSize={0.2} fontWeight={800} fill="white" textAnchor="middle" dominantBaseline="middle" letterSpacing={0.02}>{text}</text>
    </g>
  );
}

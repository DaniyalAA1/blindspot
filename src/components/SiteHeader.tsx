"use client";
import Link from "next/link";
import RefreshBanner from "./RefreshBanner";
import { Suspense, useEffect, useRef, useState } from "react";

export const BOARD_THEMES = [
  { id: "classic", name: "Moss", light: "#e8e4d4", dark: "#7c8b6f" },
  { id: "walnut", name: "Walnut", light: "#f0d9b5", dark: "#b58863" },
  { id: "ice", name: "Ice", light: "#dee6f2", dark: "#7f97b8" },
  { id: "midnight", name: "Amethyst", light: "#c9c3e6", dark: "#6a5fa8" },
  { id: "coral", name: "Coral", light: "#f3e3d3", dark: "#c9786a" },
] as const;

const KEY = "blindspot-board";

/** Runs before first paint (see layout.tsx) so the saved board colours never flash. */
export const boardThemeScript = `try{var t=localStorage.getItem("${KEY}");if(t)document.documentElement.dataset.board=t}catch(e){}`;

export default function SiteHeader() {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<string>(() =>
    typeof document === "undefined" ? "classic" : document.documentElement.dataset.board ?? "classic");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("mousedown", close); window.removeEventListener("keydown", esc); };
  }, [open]);

  useEffect(() => {
    document.documentElement.setAttribute("data-board", theme);
  }, [theme]);

  const pick = (id: string) => {
    setTheme(id);
    window.localStorage.setItem(KEY, id);
  };

  return (
    <header className="sticky top-0 z-50 border-b border-white/5 bg-zinc-950/60 backdrop-blur-xl">
      <div className="max-w-[1400px] mx-auto px-4 h-14 flex items-center gap-4">
        <Link href="/" className="flex items-center gap-2.5 group">
          <span className="grid place-items-center w-8 h-8 rounded-lg bg-gradient-to-br from-violet-500 to-sky-500 text-white text-lg shadow-lg shadow-violet-900/50 group-hover:rotate-[-8deg] transition-transform">♞</span>
          <span className="font-display text-xl font-semibold tracking-tight">Blindspot</span>
        </Link>
        <div ref={ref} className="ml-auto relative">
          <button onClick={() => setOpen((o) => !o)} aria-expanded={open}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-sm text-zinc-300 hover:bg-white/5 transition-colors" title="Board colours">
            <Swatch light="var(--sq-light)" dark="var(--sq-dark)" />
            <span className="hidden sm:inline">Board</span>
          </button>
          {open && (
            <div className="absolute right-0 mt-2 w-48 panel p-1.5 animate-[fadeUp_160ms_ease-out_both]">
              {BOARD_THEMES.map((t) => (
                <button key={t.id} onClick={() => pick(t.id)}
                  className={`w-full flex items-center gap-3 px-2 py-1.5 rounded-md text-sm transition-colors ${theme === t.id ? "bg-white/10 text-white" : "text-zinc-300 hover:bg-white/5"}`}>
                  <Swatch light={t.light} dark={t.dark} />
                  {t.name}
                  {theme === t.id && <span className="ml-auto text-violet-300">✓</span>}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <Suspense fallback={null}><RefreshBanner /></Suspense>
    </header>
  );
}

function Swatch({ light, dark }: { light: string; dark: string }) {
  return (
    <span className="grid grid-cols-2 w-5 h-5 rounded overflow-hidden ring-1 ring-white/15">
      <span style={{ background: light }} /><span style={{ background: dark }} />
      <span style={{ background: dark }} /><span style={{ background: light }} />
    </span>
  );
}

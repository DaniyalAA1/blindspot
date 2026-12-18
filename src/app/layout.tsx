import { DEMO } from "@/lib/demo";
import type { Metadata } from "next";
import { Fraunces, Geist, Geist_Mono } from "next/font/google";
import SiteHeader, { boardThemeScript } from "@/components/SiteHeader";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const display = Fraunces({
  variable: "--font-display-serif",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Blindspot",
  description: "Personalized, explainable chess game review",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${display.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: boardThemeScript }} />
      </head>
      <body className="min-h-full flex flex-col text-zinc-100">
        <div className="backdrop" aria-hidden />
        <SiteHeader />
        {DEMO && (
          <p className="w-full text-center text-xs text-zinc-400 bg-violet-500/10 border-b border-violet-400/20 px-4 py-1.5">
            Online demo: pre-analysed public games, read-only. Moves you try are still judged live by Stockfish.{" "}
            <a href="https://github.com/DaniyalAA1/blindspot" className="text-violet-300 hover:text-violet-200 underline underline-offset-2">Run it on your own games →</a>
          </p>
        )}
        {children}
      </body>
    </html>
  );
}

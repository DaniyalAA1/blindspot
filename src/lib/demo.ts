// The public online demo (NEXT_PUBLIC_BLINDSPOT_DEMO=1): bundled, pre-analysed games in demo-data/, read-only.
// Stockfish still judges the moves visitors try, but nothing is imported or bulk-analysed, and no
// live AI is called (explanations come from the cache in demo-data/, else from the rules coach).
// NEXT_PUBLIC_ so client components see it too (inlined at build time).
export const DEMO = process.env.NEXT_PUBLIC_BLINDSPOT_DEMO === "1";

export const DEMO_MESSAGE = "Not available in the online demo. Run Blindspot on your own machine to analyse your games.";

/** A 403 for API routes that import, bulk-analyse or call an AI, when running as the demo. */
export function demoBlocked(): Response | null {
  return DEMO ? Response.json({ error: DEMO_MESSAGE, demo: true }, { status: 403 }) : null;
}

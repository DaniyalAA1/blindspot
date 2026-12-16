# Blindspot

Personalized chess game review that explains **why**, not just **what**.

chess.com's review tells you the best move and an engine line. Blindspot treats each
mistake like a coach would: what your move allowed, why the engine's move is better
(including long-term reasons like pawn structure), the idea to remember, and how it
connects to the mistakes you keep making. It shows all of this on the board.

## The core rule: AI goes last

Language models are bad at chess and sound confident when they're wrong. So each layer
does only what it is good at:

| Layer | Job | Code |
|---|---|---|
| **Engine** | Stockfish 19 decides what is good: evals, best moves, lines | `src/lib/engine.ts`, `src/lib/analyze.ts` |
| **Facts** | Code computes what is *true* about a position: material, hanging pieces, pawn structure (isolated/doubled/passed/backward), king shield, center control, weak squares by color, bishops, mobility; and what changes along each engine line | `src/lib/facts.ts` |
| **Coach** | Claude turns the engine lines + verified facts + your history into a lesson and a board walkthrough. It is told never to invent moves, and its output is checked: demo steps are clamped to real engine lines, squares are validated, and any move it mentions that isn't in the lines is flagged in the UI | `src/lib/explain.ts` |
| **Profile** | Everything learned about the player: openings (grouped by family), results, how games end, time use by phase, time-trouble rate, and mistake-pattern tags from every reviewed game | `src/lib/profile.ts` |

Without an API key, a **rules-based coach** builds explanations from the same facts,
with no AI involved. The UI always labels which one you're reading.

## Run it

```bash
npm install
npm run dev            # http://localhost:3000
```

Then enter your chess.com username (imports your full public history, with clock
times) or click **try a sample Vienna game**.

### Turn on the AI coach

Two providers; without either, a rules-based coach explains from engine facts only.

**Gemini (free tier).** Create a key at Google AI Studio and put it in `.env.local`:

```bash
GEMINI_API_KEY=...             # free tier: rate-limited, and Google may use requests to improve its products
# GEMINI_MODEL=gemini-4-hydrogen   (default; any free-tier Gemini model id works)
```

**Claude.** The Anthropic SDK finds credentials automatically:

```bash
ant auth login                 # browser sign-in to the Claude Console
# or put ANTHROPIC_API_KEY=... in .env.local
```

When `GEMINI_API_KEY` is set Gemini is used; force one with `BLINDSPOT_AI=claude|gemini`.
Restart `npm run dev` after changing `.env.local`. Claude runs `claude-opus-5-5` with
adaptive thinking, structured output and server-side refusal fallbacks.

## Where things live

- `data/<username>/games.json`: imported games (git-ignored)
- `data/<username>/analysis/<gameId>.json`: Stockfish analysis + mistake tags per game
- `data/<username>/explanations/`: cached AI explanations
- `data/<username>/profile.json`: the player profile (rebuilt automatically)

## Pages

- `/`: import from chess.com, or load the sample
- `/player/<username>`: profile (record, how games end, time usage, mistake patterns, openings) + game list
- `/review/<username>/<gameId>`: the review. Board, eval bar and graph, your time per move,
  key moments ranked by cost, coach panel, step-by-step walkthrough, and a played-vs-best
  line comparison with verified facts. Arrow keys step through the game.

## Scripts

- `npx tsx scripts/smoke.mts`: analyze the sample game in the terminal and print facts
- `npx tsx scripts/explain-smoke.mts`: print an explanation for one moment

## Analysis details

- Stockfish 19 NNUE (WASM, single-threaded) in a pool of Node child processes, depth 16, MultiPV 3.
- Move classification uses lost win-percentage points (Lichess's curve): inaccuracy ≥5, mistake ≥10, blunder ≥15.
- Accuracy uses Lichess's per-move formula, averaged.

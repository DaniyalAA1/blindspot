# Blindspot

Personalized chess game review that explains **why**, not just **what**.

chess.com's review tells you the best move and an engine line. Blindspot treats each
mistake like a coach would: what your move allowed, why the engine's move is better
(including long-term reasons like pawn structure), the idea to remember, and how it
connects to the mistakes you keep making. It shows all of this on the board.

![Blindspot review: find the move you missed, then see why, drawn on the board](docs/demo.gif)

*A key moment starts as a puzzle. Find the move, then read why it works: Stockfish picks the moves, code checks the facts, and the AI only explains (labelled in the UI).*

### What it does for you

- **Review**: every key moment starts as a puzzle. Try your own move first, see the reply that punishes the
  mistake, then read why, with pins, forks and skewers drawn on the board.
- **Your patterns**: mistakes from all your reviewed games are grouped by pattern (hung pieces, missed tactics,
  king safety, time trouble...) and come back as spaced-repetition puzzles.
- **Opening lab**: a repertoire tree built from your own games. It shows the moves where you keep slipping and
  the replies that give you trouble, and lets you drill them.
- **Clock lab**: shows whether your long thinks actually find better moves, and trains you to spot the strong
  move fast.
- **Today's training and drills**: one daily session and a weekly plan, ranked by how much each weakness costs.

### Progress

| Milestone | Status |
|---|---|
| 1. Game review: import, Stockfish analysis, facts layer, free AI coach, player profile | ✅ Done |
| 2. Interactive review: animated board, "your move first" quizzes, tactic overlays, spaced repetition | ✅ Done |
| 3. Opening lab, clock lab, daily training, highest-value fixes | ✅ Done |
| 4. Targeted drills: decks by motif, weekly plan, opening line drills | ✅ Done |
| 5. Public demo: hosted, with pre-analysed sample players | 🚧 Next |
| 6. Live analysis for any chess.com username | Planned |

Detailed status is in [NEXT_STEPS.md](NEXT_STEPS.md). 108 unit tests: `npm test`.

## The core rule: AI goes last

Language models are bad at chess and sound confident when they're wrong. So each layer
does only what it is good at:

| Layer | Job | Code |
|---|---|---|
| **Engine** | Stockfish 19 decides what is good: evals, best moves, lines | `src/lib/engine.ts`, `src/lib/analyze.ts` |
| **Facts** | Code computes what is *true* about a position: material, hanging pieces, pins, skewers and forks, which pieces each side loses in a line, pawn structure (isolated/doubled/passed/backward), king shield, center control, weak squares by color, bishops, mobility; and what changes along each engine line | `src/lib/facts.ts` |
| **Coach** | A free AI (Gemini free tier, else a local model, else rules) turns the engine lines + verified facts + your history into a lesson and a board walkthrough. It is told never to invent moves, and its output is checked: demo steps are clamped to real engine lines, squares are validated, and any move it mentions that isn't in the lines is flagged in the UI | `src/lib/explain.ts` |
| **Profile** | Everything learned about the player: openings (grouped by family), results, how games end, time use by phase, time-trouble rate, and mistake-pattern tags from every reviewed game | `src/lib/profile.ts` |

When no AI is available, a **rules-based coach** builds explanations from the same facts,
with no AI involved. The UI always labels which one you're reading.

## Run it

```bash
npm install
npm run dev            # http://localhost:3000
```

Then enter your chess.com username (imports your full public history, with clock
times) or click **try a sample Vienna game**.

### Turn on the AI coach (free)

The coach tries, in order: **Gemini free tier** → **a local model on your machine** →
a rules-based coach that explains from engine facts only. Nothing here costs money.

**Gemini (free tier).** Create a key at Google AI Studio and put it in `.env.local`:

```bash
GEMINI_API_KEY=...   # rate-limited; on the free tier Google may use requests to improve its products
```

Several free models are tried in turn when one is overloaded (`GEMINI_MODEL` pins one).

**Local model (Ollama).** Runs on your Mac, offline, no limits, nothing leaves the machine:

```bash
ollama pull qwen3.5:4b-q4_K_M        # once, ~3.3 GB; fits 8 GB of RAM
# `npm run dev` starts `ollama serve` in the background if it is installed and not running
# OLLAMA_MODEL=...  OLLAMA_HOST=...  (optional overrides in .env.local)
```

**Claude (optional, paid).** Only used with `BLINDSPOT_AI=claude` plus `ant auth login`
or `ANTHROPIC_API_KEY`. `BLINDSPOT_AI=gemini|ollama` forces a single provider.

Restart `npm run dev` after changing `.env.local`. Whatever the provider, it only explains:
moves come from Stockfish, facts from code, and every move it mentions is checked.

## Where things live

- `data/<username>/games.json`: imported games (git-ignored)
- `data/<username>/analysis/<gameId>.json`: Stockfish analysis + mistake tags per game
- `data/<username>/explanations/`: cached AI explanations
- `data/<username>/profile.json`: the player profile (rebuilt automatically)

## Pages

- `/`: import from chess.com, continue with an imported player, or load the sample; shows AI coach status
- `/player/<username>`: **Train your blindspots** (your mistakes as puzzles, by pattern), profile (record,
  how games end, time usage, mistake patterns, openings) and the game list
- `/review/<username>/<gameId>[?ply=N]`: the review. An animated board (spring moves, captures fly to a tray,
  pins/skewers/forks drawn, sounds), **your move first** quiz at each key moment, the coach's lesson, a
  walkthrough you can autoplay, a line scrubber, eval graph with hover, time per move, and a played-vs-best
  comparison. Keys: ← → step (the game, or the line being explored), space plays/pauses a line, Esc exits it.

## Scripts

- `npx tsx scripts/smoke.mts`: analyze the sample game in the terminal and print facts
- `npx tsx scripts/explain-smoke.mts`: print an explanation for one moment
- `BLINDSPOT_DATA_DIR=demo-data npx tsx scripts/build-demo.mts [player] [games] [reviews]`: build the online
  demo's data from a player's recent public chess.com games (opponents anonymised; resumable)

## Online demo

`NEXT_PUBLIC_BLINDSPOT_DEMO=1` runs Blindspot as a read-only demo over the bundled `demo-data/` folder:
pre-analysed public games, no imports, no bulk analysis and no live AI calls (saved explanations, else the
rules coach). Stockfish (the 1.8 MB lite build) still judges every move a visitor tries, and their puzzle
progress is kept in a temp folder. To host it on Vercel, import the repo and set the environment variable
`NEXT_PUBLIC_BLINDSPOT_DEMO=1`. Local data (`data/`) and the Lc0/Maia engines are never bundled.

## Analysis details

- Stockfish 19 NNUE (WASM, single-threaded) in a pool of Node child processes, depth 16, MultiPV 3.
- Move classification uses lost win-percentage points (Lichess's curve): inaccuracy ≥5, mistake ≥10, blunder ≥15.
- Accuracy uses Lichess's per-move formula, averaged.

## License

MIT, see [LICENSE](LICENSE).

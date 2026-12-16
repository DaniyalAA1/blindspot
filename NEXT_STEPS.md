# Blindspot: status and next steps

## Built so far

### Milestone 1: game review
- **Import**: full chess.com history by username (public API, no login), incremental re-sync, clock times per move.
- **Engine**: Stockfish 19 NNUE in a 4-process pool. Every position at depth 16 with 3 candidate lines; ~20s per game.
- **Classification and accuracy**: Lichess win% curve. Key moments ranked by how much win chance each cost.
- **Facts layer** (`src/lib/facts.ts`, tested): material, hanging pieces, **pins, skewers and forks** (with the squares
  involved), exactly which pieces each side loses in a line, pawn structure, king shelter, center control, weak
  squares by color, bishops, mobility.
- **Pattern tags** per mistake: hung piece, missed or allowed tactic, missed or allowed mate, snap trade, king safety,
  pawn structure, center control, passive pieces, development, dark- or light-square weakness, moved too fast,
  overthinking, time trouble.
- **Coach, free by default**: Gemini free tier (falls back across free models) → a local model through Ollama
  (`qwen3.5:4b`, started by `npm run dev`) → rules. Claude only with `BLINDSPOT_AI=claude`. Every provider only
  explains: output is schema-validated, unknown moves are flagged, and the source is labeled in the UI.
- **Profile**: record by time control, how games end, openings by family (with sub-lines and a W/D/L bar), seconds
  per move by phase, time-trouble rate, mistake patterns across reviewed games.

### Milestone 2: immersive review (this round)
- **Custom board**: pieces glide with a spring; captured pieces fly in an arc into the capturer's tray (+material);
  classification badge on the moved piece; arrows; click or drag to move.
- **Sound** (synthesized, no files): move click, capture thunk, check tone, castle, tactic chime, right/wrong.
  Mute toggle (remembered).
- **Tactic overlays**: pins, skewers and forks are drawn on the board with labels, in the game and in every line.
- **Your move first**: each key moment starts as a puzzle. Stockfish judges whatever you play (`/api/try`); on a miss
  the opponent's punishing reply plays on the board; then the explanation unlocks. Toggle "Quiz me first".
- **Line scrubber**: slider, play/pause, step, move chips, ← → / space / Esc.
- **Walkthrough autoplay** ("Play the walkthrough") and **game autoplay** ("play").
- **Game header**: result and how it ended, accuracy and move-quality counts for both sides, prev/next moment.
- **Train your blindspots** (player page): every reviewed mistake grouped by pattern, as mini-board puzzles;
  "random puzzle" per pattern. Opens `/review/<user>/<game>?ply=N` in quiz mode.
- **Spaced repetition**: the first try at each puzzle is saved (`data/<user>/puzzles.json`). Misses come back right
  away; solves come back after 1, 3, 7, 21, then 60 days. The trainer shows new / due / mastered counts, "Practice"
  opens the next due puzzle, and the quiz offers "Next puzzle".
- **Home**: quick links to imported players, AI coach status (which free coach is ready).
- **Speed**: parsed games are cached in memory (a 100 MB `games.json` used to be parsed on every request).

## Suggested next steps (in order)

1. **Opening trainer (your Vienna request).**
   - Repertoire tree from your games: positions after 1.e4 e5 2.Nc3, frequency and score per branch.
   - Where you leave theory or lose the thread: first eval drop per line (your Max Lange losses stand out).
   - "Learn the ideas" lessons per branch (f4 break, Bc4 vs f4 setups, typical f7 sacrifices), grounded in engine
     lines, with board demos; then drill mode (play your side from memory).
2. **Background analysis of your whole history** at lower depth, so patterns come from thousands of games, not 11.
   Run it in a worker so the UI stays fast.
3. **Ask the coach.** A chat on the review page ("why not Nd5 here?"). Every move asked about goes through Stockfish
   first.
4. **Opponent mistakes you missed.** Key moments are only your own errors; add "chances you missed" when the
   opponent blundered and you didn't punish it.
5. **Multi-user later.** Swap `src/lib/store.ts` for SQLite or Postgres, add accounts, move engine work to a queue.

## Known limitations

- Free AI quality varies: when Google's free tier is overloaded the smallest Gemini or the local 4B model answers,
  and they sometimes get details wrong (the label shows which model wrote it). The code-verified facts and the
  walkthrough from code limit the damage.
- The hanging-piece check ignores x-rays; pins are detected separately but not yet used to refine "hanging".
- Phase detection is heuristic (material plus move number). "Book" moves aren't recognized (no opening book).
- Analysis runs in the Next.js server process, so pages load slowly during batch analysis.
- Board sounds and motion respect `prefers-reduced-motion` for animation, but sound is on by default (🔊 to mute).

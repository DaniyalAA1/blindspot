# Blindspot: status and next steps

## Built in milestone 1 (game review)

- **Import**: full chess.com history by username (public API, no login), incremental re-sync, clock times per move.
- **Engine**: Stockfish 19 NNUE in a 4-process pool. Every position at depth 16 with 3 candidate lines; ~20s per game.
- **Classification and accuracy**: Lichess win% curve. Key moments ranked by how much win chance each cost.
- **Facts layer**: material, hanging pieces, pawn structure, king shelter, center control, weak squares by color,
  bishops, mobility. Each engine line is played out and the changes are described in plain language.
- **Pattern tags** per mistake: hung piece, missed or allowed tactic, missed or allowed mate, snap trade, king safety,
  pawn structure, center control, passive pieces, development, dark- or light-square weakness, moved too fast,
  overthinking, time trouble.
- **Coach**: Claude (`claude-opus-5-5`) gets only engine lines, verified facts, and the player profile, and returns
  a structured lesson with a board walkthrough. Its output is validated. A rules-based coach covers the no-key case.
- **Profile**: record by time control, how games end, openings grouped by family (with sub-lines), seconds per move
  by phase, time-trouble rate, and mistake patterns accumulated across reviewed games.
- **UI**: review page (board, eval bar and graph, time-per-move chart, key moments, coach panel, animated
  walkthrough, played-vs-best comparison) and player page (profile, openings, filterable game list, batch analysis).

## Not yet verified

- **The Claude coach has not run against the live API.** No credentials were available while building. The
  request shape follows the SDK types (and type-checks), but the first live run may need prompt tuning.
  Run `ant auth login` (or set `ANTHROPIC_API_KEY` in `.env.local`), restart, and review a game.

## Suggested next steps (in order)

1. **Tune the coach on your real games.** Review 5–10 of your games with the AI on and note where the
   explanations are vague or off. Then tighten the prompt and facts. Consider a small eval set of positions
   with "gold" explanations.
2. **Opening trainer (your Vienna request).**
   - Build your repertoire tree from your games: the positions you reach as White after 1.e4 e5 2.Nc3, how often,
     and your score from each.
   - Mark where you *leave theory or lose the thread*: the first move in each game where your eval drops, by line.
   - Add an opening explorer for reference moves. Lichess has a public opening-explorer API; check its terms
     before relying on it.
   - "Learn the ideas" lessons: Claude explains each branch's plans (f4 break, Bc4 vs. f4 setups, typical
     sacrifices on f7), grounded in engine lines from that position, with board demos.
   - Drill mode: play your side of the line from memory; the app checks the moves.
3. **Cross-game pattern mining.** Background-analyze your whole history (at lower depth for speed), then show:
   - "You hang pieces most often in the middlegame after spending under 5 seconds."
   - "Your dark-square problems show up after you trade your dark-squared bishop in the Vienna."
   - A "your blindspots" dashboard with example positions for each pattern, as puzzles.
4. **Puzzles from your own mistakes.** Every missed tactic becomes a puzzle you retry later (spaced repetition).
5. **Ask the coach.** A chat on the review page ("why not Nd5 here?"). Any move you ask about first goes through
   Stockfish, so the answer stays grounded.
6. **Multi-user later.** Swap `src/lib/store.ts` for SQLite or Postgres, add accounts, and move engine work to a queue.

## Known limitations

- The hanging-piece check ignores pins and x-rays, so it is only surfaced alongside engine lines that confirm it.
- Phase detection is heuristic (material plus move number).
- "Book" moves aren't recognized yet (no opening book), so early slips are judged by the engine alone.
- Analysis runs in the Next.js server process. During batch analysis, other pages load slowly (CPU contention).

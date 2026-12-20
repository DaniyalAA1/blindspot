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

### Milestone 3: opening lab and improvement plan
- **UI theme**: ink-violet palette, frosted panels, Fraunces headings, sticky header, board colour themes (saved,
  applied before first paint), home hero, sticky board column on the review page.
- **Opening lab** (`/openings/<user>`, `src/lib/openings.ts`, `openingScan.ts`, tested): for each player's most-played
  openings (per colour), a repertoire tree from their own games (transpositions merged). Stockfish (depth 14, cached in
  `data/<user>/positions.json`) judges every move they play at least twice in positions they reach often.
  - **Where you go wrong**: habits ranked by games x win% lost; "playable" (small engine preference, results fine) is
    kept separate so we never tell someone to drop their opening.
  - **Replies that give you trouble**: opponent moves after which they score 8+ points below their average, with their
    usual answer judged, or the later slip if the answer is fine.
  - **Ideas**: the typical position of their main line with code facts (pawn breaks: new `pawnBreaks` in facts.ts,
    files, center, castling) and Stockfish's continuation. "Explain my opening" asks the free coach for plans; warnings
    are written by code, and AI sentences naming unknown moves or breaks, or advising against Stockfish, are dropped.
  - **Explorer**: click through your own tree (count, score bar, engine verdict per move, Stockfish's move if you've
    never played it).
  - **Drills**: play the whole opening from memory against your real opponents' reply frequencies, or drill a single
    leak (spaced repetition via `puzzles.json`, key `op-...`).
- **Your highest-ROI fixes** (player page, `src/lib/plan.ts`): ranked by points at stake: opening leaks, weakest
  frequent opening, losses on time (with pace per phase), top mistake pattern, big unscanned openings.
- **Repertoire check** (review page): flags moves where a game repeats a known leak (or avoids it), across
  transpositions, with a "Drill it" link that opens the lab with that drill running (`?drill=<leak id>`).
- **Scan all my openings** (lab): scans every favourite in turn so the plan and the repertoire check cover them all.
- **Clock lab** (`/clock/<user>`, `src/lib/clock.ts` tested, `clockScan.ts`): a "long think" is relative to the
  player's own pace per time control (max of 3x their median, 4% of base, 5s). Every long think in the last 200
  timed games, plus a normal-speed baseline, is judged by Stockfish (depth 12, cached) and bucketed by position kind
  (new facts: `kingPressure`, `positionKind`, `checksAndCaptures`) and "opportunity" (one move clearly best).
  Shows code-written insights (long vs normal-speed success, where the minutes go, what the missed moves were:
  check / capture / threat / quiet), clock per opening (first 10 moves, clock left after move 15, time-loss rate),
  and **Spot it fast**: timed puzzles from the player's own missed strong moves, beat-your-long-think-line timer,
  checks-and-captures reveal, spaced repetition (`tm-` keys).
- **Today's training** (`/train/<user>`, `src/lib/training.ts` tested, `trainPools.ts`): one daily session mixing
  reviewed mistakes, opening habits and Spot-it-fast positions. Slots are shared by the win chance each source gave
  up (min 2 each), due misses first, then new positions by cost, interleaved. Every first try is judged by
  Stockfish (`/api/train/judge`), feeds spaced repetition and `training-log.json`; the page shows streak, weekly
  first-try rate and last-2-weeks vs before per source, plus the ranked plan. Shared `TrainRunner` component.
- **Clock lab v2**: Spot it fast runs in rounds of 10 from the due queue; long-think success month by month
  (`ClockReport.monthly`, report v2); plan gets a "Long thinks that don't find the move" item from the clock report.
- **Pick a plan** (quiet-position trainer): quiet long thinks get Stockfish's top 3 (clock report v3), and
  the ones that went wrong become multiple-choice positions: Stockfish's candidates plus the game move, each with
  its idea from the new `moveIdea` fact (develop, pawn break, trade, defend, threat, restrict, activate...,
  tested). Timed against the long-think line; the reveal shows what every candidate gives up and how many were
  fine. Fourth source in Today's training, its own round in the clock lab, an insight ("several moves were
  equally good in N% of your quiet long thinks") and a plan item.
- **Auto-refresh after import** (`refreshPlan.ts` tested, `refresh.ts`, `/api/refresh`): when an import adds
  games, `after()` starts a background refresh of only what the player already uses: engine-review the 5 newest
  unreviewed games (if they review games), re-judge the clock report if older than the newest game, rescan
  scanned openings whose game count changed. One job per player; progress saved in `data/<user>/refresh.json`;
  a banner under the header shows progress on every player page, a summary when done ("Reviewed 5 new games:
  32 new mistakes to train"), and Resume after a server restart. Pages reload their data when it ends.
- **Maia + learnable-first ranking** (`src/lib/maia.ts`, tested parsing; `scripts/setup-maia.sh`): Lc0 v0.32.1
  built locally (CPU/Accelerate) with Maia 1 weights 1100-1900 in `engines/` (git-ignored; optional, features
  switch off without it). Maia only predicts what humans at a rating play; Stockfish still decides what is good.
  `profile.currentRating` (median of the last 100 games, PROFILE_VERSION 3) picks the model. Every training
  position gets `learnable` = share of peers who play a good move (cached in `data/<user>/maia.json`); new
  positions are ordered by cost x (0.15 + 0.85 x learnable). Trainer notes after answering: "🎯 A blindspot: 62%
  of players around 1400 find this" or "Hard for your level".
- **Missed chances** (`src/lib/chances.ts`, tested): every opponent move that gave up 10+ win% is a chance; the
  player's reply "missed" it if it gave back 5+ points and 40%+ of the gift (Stockfish's numbers only). Review page:
  "Your opponent's mistakes" with "You punished N of M" and a "Find the punishment" quiz; the coach is handed the
  opponent's mistake (`MoveFacts.opponentGift`) so the story is the chance missed. Missed replies get the
  `missed-punish` tag (trainer group "Let a mistake go", added on load for older reviews). Profile `chances`
  stats (PROFILE_VERSION 4) and a plan item "Punish your opponents' mistakes" (`?pattern=` opens that trainer group).
- **Lessons** (`/lessons/<user>`; `src/lib/concepts.ts`, `lessons.ts` tested, `lessonData.ts`, `lessonCoach.ts`): the
  weakness -> lesson pipeline. Each reviewed mistake (7%+ lost) is filed under one concept: new board-verified
  concept facts in `facts.ts` (`conceptFacts`, tested: bishop walled in by its own pawn, knight on the rim, early queen,
  king left in the centre, same piece twice in the opening) or the existing pattern tags (loose pieces, their threat,
  forcing moves, punish the mistake, king shelter, pawn moves, centre, activity, development, trades, colour
  complex, blunder check, clock). Concepts are ranked by points lost with games from the last 90 days counting double
  (min 3 mistakes). A lesson: the principle and a plain-language idea that reaches beyond chess (hand-written in
  `concepts.ts`), "ask yourself" questions, stats and 60-day trend; up to 3 examples from the player's games with
  code-written notes (what their move changed, what was left loose, the threat, Stockfish's line and material result)
  and both lines played on the board with chess.com-style badges; an optional "Coach's take" (free AI, given only the
  verified notes; sentences naming unknown moves dropped; source labelled; cached in `lesson-takes.json`); a test on
  the concept's due positions through `TrainRunner` (spaced repetition shared with the blindspot trainer).
  chess.com-like look (warm greys, chunky green buttons, coach bubble) scoped to `.cc` in globals.css. The plan's
  "recurring mistake" item now points at the top lesson (and absorbs the missed-chances item when that is the lesson).
- **Leak history**: a 12-month chart per leak (repeats vs avoids), computed when the report is served. Fixed: two
  habits at the same position used to share one counter in the 30-day trend; trends are now recomputed on serve.
- **Stress test + chess.com edge cases** (`tests/chesscom.test.mts`): variants skipped; empty, missing and malformed
  PGNs; daily games; missing ECO and ratings (now normalized to 0, were undefined); custom start positions; abandon and
  timeout-vs-insufficient results. Unknown openings are kept out of the opening stats; looking up a player with no
  data no longer creates a `data/` folder. Every API answers for a 5,971-game player, a 1-game player and an unknown
  name (single calls 0.02-0.3s). 40 parallel calls during an engine review all succeed, about 3s each, because the
  server works through them one at a time (60-100ms each).
- **Lichess import** (`src/lib/lichess.ts`, `players.ts`, `tests/lichess.test.mts`): a third game source through the
  public export API (clocks, opening names; `since` for incremental sync). Lichess players are stored as
  `<name>@lichess` (folder, URLs; chess.com players unchanged). Neither site allows `@` in usernames, so keys can't
  collide. Lichess game ids are case-sensitive, so they're stored lowercase plus a case mask (`abcd1234-5`).
  Speeds: ultraBullet becomes bullet, classical stays classical, correspondence becomes daily. Draws are told apart
  from the final position (repetition, 50-move, insufficient material). Skipped: variants, from-position, AI games,
  aborted or unfinished games. Ratings are kept on Lichess's scale and labelled; the home page has a
  chess.com/Lichess switch, and the player and review pages name the site.
- **Leak trends**: each leak shows how often it was faced and repeated in the last 30 days; the plan drops habits
  already broken (faced 2+ times recently, never repeated).

- **Whole-history review** (`backfill.ts`, `backfillPlan.ts` tested, `/api/backfill`): Stockfish reviews every
  game of 10+ plies, newest first, at depth 12 (about 10x faster than 16; on 8 games it found 36 of 43 depth-16
  mistakes and the same best move 86% of the time). One game at a time in the engine child processes, so pages stay
  fast; progress saved per game in `data/<user>/backfill.json`; pause/resume on the player page; a run cut off by a
  server restart resumes on the next status poll. Profile rebuilt every 25 games. ~5 hours for 5,900 games.
  Quick reviews say so on the review page, with a "Full-depth review" button. Training answers are always judged by
  a live Stockfish search, so a shallow best move never marks an answer wrong.
- **Review index** (`reviewIndex.ts`, tested): a compact digest of every review (moments with best moves, chances),
  updated only for review files that changed, in `data/<user>/review-index.json`. The profile and trainer read it
  instead of thousands of ~130 KB review files (profile rebuild 25 ms). `writeJson` uses unique temp names so two
  jobs saving the same file can't break each other's rename.

- **Maia on the Lichess scale** (`ratingScale.ts`, tested): Maia's models are Lichess ratings, so a chess.com
  player's recent blitz median is converted with the ChessGoals table (July 2026, chess.com blitz -> Lichess blitz)
  before picking a model. `profile.lichessLevel` (PROFILE_VERSION 5). itzdenial: 1366 mixed -> ~1280 blitz ->
  1662 Lichess, so the 1700 model instead of 1400. Trainer notes say "players at your level (Lichess N)". No
  published table exists for chess.com rapid or bullet; those fall back to the blitz table.
- **Engine priorities** (`engine.ts`): the pool hands each search to the next free engine, and page requests go
  before background work (whole-history review, refresh after import). A page waits for at most one background
  search per engine.
- **Ask the coach** (`ask.ts` tested, `askCoach.ts`, `/api/ask`, `AskCoach.tsx`): a chat under the review for
  the position on the board. Code reads the moves a question names (lowercase letters, castling with zeros, b-pawn
  vs bishop) and checks they are legal; Stockfish judges each (plus the played and best moves); code describes each
  line (`lineOutcome`, `conceptFacts`, `moveIdea`). The free AI answers from those facts only; sentences naming
  unchecked moves are dropped, with a rules answer if nothing is left. Verdicts are streamed first (~2-8 s), the
  coach's answer after (free Gemini can take a minute when busy). Clicking a move in a line plays it on the board.
  Hidden while "Quiz me first" is asking.

- **Are you improving?** (`progress.ts` tested, `/api/progress`, `/progress/<user>`, `LineChart.tsx`): from the
  review index (digests now carry the player's accuracy, DIGEST_VERSION 2). Last 90 days vs the same 90 days a
  year earlier (or the earliest reviewed games), as tiles with an icon + word trend; accuracy and costly mistakes
  (10+ points) per game by month; small multiples for the top 8 patterns and the 3 phases; time-control filter;
  hover/keyboard crosshair; a table view. Months with < 5 reviewed games are left out. Linked from the player page.
- **Ask the coach, round 2**: first answers are saved per position, review and question (`ask-cache.json`, 500
  max): a repeat is instant (36.9 s -> 11 ms). Also on lesson examples (chess.com look) and on answered trainer
  positions from your games (Today's training, lesson tests, clock lab), with lines on that page's board.
- **Scaling for the whole history**: `/api/moments?view=summary` for the player-page trainer (234 KB instead of
  2.9 MB, constant as reviews grow) and `?view=next` for the review page; built moments cached until the review
  index changes (`reviewGeneration`).
- **Lessons weighted toward now**: each mistake counts half as much per 182 days of age (`recencyWeight`), so a
  habit fixed long ago sinks below one you still have; points and share stay unweighted. Examples and test order
  use the same weighting (recent first). Each lesson says "Fading / Happening more / Still happening / Not
  lately" (last 90 days vs the year before, or all earlier games when that year has < 20 reviewed games) and
  "Last happened N days ago · N times in the last 90 days". Lesson examples from quick (depth-12) reviews are
  re-reviewed at full depth in the background (`confirmExamples.ts`, triggered by `/api/lessons`, engine priority
  "now"); the overview re-loads every 30 s until that's done, and unconfirmed examples are marked.


### Targeted drills (branch `drills`)
- **Drills hub** (`/drills/<user>`; `src/lib/drills.ts` tested, `drillData.ts`, `/api/drills`, `DrillsClient.tsx`): every
  reviewed mistake (7%+ lost), opening habit, Spot-it-fast and Pick-a-plan position is filed into decks by what it
  trains: **openings** you play (10+ games; early mistakes + opening-lab habits, with games and score),
  **tactics** by motif (new `tacticMotif` fact, tested: mate, fork, discovered attack, pin, skewer, free material,
  winning check; plus "punish the mistake"), **threats and blunders**, **positional ideas** (lesson concepts + Pick a
  plan), **endgames** by material (pawn, rook, minor, queen, rook+minor, queen+more; only real endings, 6 pieces or
  fewer) and **the clock**. A position can sit in two decks (an opening and a motif); mixes never repeat it.
- **ROI ranking**: points lost (win% / 100) with each mistake halved per 182 days of age, x (1 - 0.7 x mastered share)
  x (0.6 + 0.4 x share ready now). A deck with nothing in the last 90 days (with 30+ recent reviewed games) is
  "Not lately" and keeps 30%. Cards show points per 100 games over the last 90 days, a trend (last 90 days vs the
  year before, per reviewed game), positions, last seen, and this month's first-try rate.
- **Sessions**: one deck, a category mix (`cat:<category>`, its top 3), or "top": the three highest-ROI decks, one per
  category. Drill order: missed-and-due, then new (recent x cost, Maia learnable-first), then due reviews. 5/10/20
  positions, untimed or 15s/30s per position. Same `TrainRunner`, judge API and spaced repetition as everything else
  (ids `m:`, `op-`, `tm-`, `qp-`), so a drill counts in Today's training and lessons too.
- Concept + motif per mistake are cached in `data/<user>/drill-tags.json` (`TAGS_VERSION`): cold build 8-12 s -> ~0.3 s.
- Links: player page ("🎯 Drills" button and a "Your top drills" card), Today's training, each lesson ("Drill"), and
  each plan item that has a deck ("🎯 Targeted drill").
- **Why it works** card after each answer: the motif of the answer (fork, pin, skewer, discovered attack, mate, free
  material, check) named and drawn on the board (`tacticMotif` now returns the tactic/line to draw; `motifs.ts`
  holds the idea and the habit). For positions from your games, a second tab shows **what your game move allowed**:
  Stockfish's best reply, drawn. Source: rules.
- **Allowed-tactic decks** (`alw:<motif>`, under Threats and blunders): your move let them fork / pin / mate / take
  material. Review digests now keep Stockfish's best reply to each mistake (`DIGEST_VERSION` 3, `replyUci`).
- **Weekly plan** (`weekOf`, `pickWeekDecks`, `dayDeck`, `nextPlans` in drills.ts, tested): three focus decks in
  different areas, kept all week in `data/<user>/drill-plan.json`; Mon-Sat rotate (two days each), Sunday mixes all
  three; next week last week's decks count half, so the plan rotates unless one still dominates. Sessions
  `?deck=today` / `?deck=week`. Local calendar days.
- **Opening decks** have "Play the line": the opening lab's line drill, started from `?drill=line`.
- **Review page, calmer**: the move you're on comes right under the header; the explanation leads with the headline
  and "Take this with you", the rest behind "Read more"; engine lines behind "Compare the lines"; the 5 biggest key
  moments with "+N smaller"; opponent mistakes show the ones you missed (punished ones a click away).
- Mobile: checked every page at 390 px for horizontal overflow (player page buttons wrap, openings table scrolls).

## Suggested next steps (in order)

**In progress: online demo** (branch `demo-mode`). `demo-data/` is built (500 games, 60 reviewed, 10 openings, clock
lab) and the demo build was checked locally. To finish:
1. Fast-forward `main` to `demo-mode` and push (`demo-data/` is committed).
2. Vercel: import the repo, set `NEXT_PUBLIC_BLINDSPOT_DEMO=1`, deploy, and check there that Stockfish judges a tried
   move (it runs as a child process, untested on Vercel). Then add the link to the README and resume.
3. Optional: review more games (`BLINDSPOT_DATA_DIR=demo-data npx tsx scripts/build-demo.mts hikaru 500 150`, skips
   done ones; keep the laptop awake) and save Gemini explanations for the top moments.

0. **Drills, next:** a weekly recap (what improved in last week's three decks); per-motif hints on the board before
   answering (e.g. pulse the loose piece after 20 s); "allowed" decks could ask for the opponent's reply first ("what
   does their best move do?") before asking for a safe move; the opening lab doesn't list every family the drills
   do, so "Play the line" can open the lab's first opening for rare ones.

1. **Follow-ups from Lichess and the stress test.**
   - Two background jobs writing `positions.json` at the same time can drop some cache entries (it's only a cache,
     and they get recomputed later). Serialize those writes.
   - Leak drills already reach the daily session (Today's training); a separate Practice-queue entry was skipped.
2. **After the whole-history review finishes**: the half-life refits itself; glance at the lessons on all ~5,900
   games.
3. **Ask the coach, next:** follow-up questions are not cached (only first questions); a chat history per
   position could be kept.
4. **Multi-user later.** Swap `src/lib/store.ts` for SQLite or Postgres, add accounts, move engine work to a queue.

## Known limitations

- Free AI quality varies: when Google's free tier is overloaded the smallest Gemini or the local 4B model answers,
  and they sometimes get details wrong (the label shows which model wrote it). The code-verified facts and the
  walkthrough from code limit the damage.
- The hanging-piece check ignores x-rays; pins are detected separately but not yet used to refine "hanging".
- Phase detection is heuristic (material plus move number). "Book" moves aren't recognized (no opening book).
- Analysis runs in the Next.js server process, so pages load slowly during batch analysis.
- Board sounds and motion respect `prefers-reduced-motion` for animation, but sound is on by default (🔊 to mute).

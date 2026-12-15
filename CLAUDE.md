@AGENTS.md

# Blindspot

Personalized chess game review. See README.md for architecture, NEXT_STEPS.md for status.

## Rules for working in this repo

- **AI goes last.** Stockfish decides what is good (`src/lib/engine.ts`, `analyze.ts`); code decides what is true
  (`src/lib/facts.ts`); Claude only explains what it is handed (`src/lib/explain.ts`). Never let the model pick
  or invent moves. Validate its output, and keep the "source: claude | rules" label visible in the UI.
- New position facts belong in `facts.ts` with a test in `tests/facts.test.mts`.
- When the `PlayerProfile` shape changes, bump `PROFILE_VERSION` in `src/lib/profile.ts`.
- `data/` is local user data and git-ignored. Never commit it.
- Checks: `npm test`, `npx tsc --noEmit`, `npm run lint`.

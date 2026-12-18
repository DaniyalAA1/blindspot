// The coach. The AI goes LAST: it receives engine lines and code-verified facts and
// turns them into a lesson. It never decides what the best move is.
// Providers are tried in order: Gemini free tier (when GEMINI_API_KEY is set), then a local
// model through Ollama. Claude is used only when BLINDSPOT_AI=claude. Setting BLINDSPOT_AI
// to gemini or ollama uses just that one. If every provider fails, the rules coach answers.
import { DEMO } from "./demo";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { NAME, summarizeSide } from "./facts";
import type { DemoStep, Explanation, Game, MoveFacts, PlayerProfile, PlyAnalysis } from "./types";

export const MODEL = "claude-opus-5-5";
// Free-tier models, tried in order when one is overloaded (503) or rate-limited (429).
export const GEMINI_MODELS = process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.5-flash-lite"];

export const OLLAMA_HOST = process.env.OLLAMA_HOST || "http://localhost:11434";
export const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "qwen3.5:4b-q4_K_M";

export type AIProvider = "claude" | "gemini" | "ollama";
export function aiProviders(): AIProvider[] {
  if (DEMO) return []; // the public demo never calls an AI: cached answers, else the rules coach
  const forced = process.env.BLINDSPOT_AI;
  if (forced === "claude" || forced === "gemini" || forced === "ollama") return [forced];
  return process.env.GEMINI_API_KEY ? ["gemini", "ollama"] : ["ollama"];
}

const DemoStepSchema = z.object({
  line: z.enum(["played", "best"]),
  plies: z.number().int(),
  caption: z.string(),
  highlight: z.array(z.string()),
  arrows: z.array(
    z.object({ from: z.string(), to: z.string(), color: z.enum(["green", "red", "blue", "yellow"]) }),
  ),
});

const ExplanationSchema = z.object({
  headline: z.string(),
  whatWentWrong: z.string(),
  whyBestIsBetter: z.string(),
  theIdea: z.string(),
  lesson: z.string(),
  personalNote: z.string().nullable(),
  demo: z.array(DemoStepSchema),
});

const SYSTEM = `You are Blindspot, a chess coach in the spirit of the best YouTube teachers: clear, warm, concrete, a little playful, never condescending. You explain *why*, in plain language a club player can absorb, and you always tie the idea to something they can see on the board.

You are given:
- Engine lines from Stockfish (the source of truth for what is good or bad).
- Facts about the position computed by code (material, hanging pieces, pins, skewers, forks, which pieces each side loses in a line, pawn structure, king safety, center control, weak squares, bishops). These are verified.
- The player's history, when available.

Hard rules, because a wrong explanation is worse than none:
1. Only mention moves that appear in the provided lines ("played", "best", "alternative") or in the game moves you are given. Never invent a variation.
2. Only state positional facts that appear in the provided facts or follow directly from the given lines. If you are unsure, say less.
3. Never contradict the engine. If the best move's advantage is long-term (structure, king safety, piece activity), say so plainly instead of inventing a tactic.
4. Speak to the player as "you". Use square names (e.g. "the d5 square") so they can find things on the board.
5. Be concise: each text field is 1-4 short sentences. No headings, no bullet lists, no markdown.
6. When the facts name a pin, skewer or fork, that tactic is the heart of the explanation: name it and the squares involved. When you say what is won or lost, name exactly the pieces from the "Pieces captured in this line" fact, in natural words (e.g. "you lose your queen for a bishop"); never estimate material from the point count, and never quote the fact labels themselves.

Field guide:
- headline: one punchy sentence naming the core issue (e.g. "Qxd5 grabs a pawn but leaves your bishop on f4 hanging").
- whatWentWrong: what the played move allowed, concretely (the opponent's reply and what it wins or achieves). When "opponentJustErred" is set, the real story is the chance you missed: start by saying their move was a mistake, then that your move let it go.
- whyBestIsBetter: what the best move does, and why it is better; mention long-term factors if that is where the advantage is.
- theIdea: the plan or concept behind the best move that applies beyond this exact position.
- lesson: one transferable habit or rule of thumb, phrased as advice.
- personalNote: if the player's history shows this same pattern (see "pattern history"), connect the dots in one or two sentences; otherwise null. Never fabricate history.
- demo: 2-5 steps that walk the player through the position on a board, like a teacher moving pieces on a demo board. Each step shows the first "plies" moves of the "played" or "best" line (0 = the position before the move, 1 = after the first move of that line, and so on up to the line's length). Arrows and highlights are drawn on the position AFTER those moves, so they must make sense there (e.g. to show the best move itself, use plies 0 with an arrow for that move). Start with the played line to show the problem, then the best line to show the fix, and end on the position that best shows the long-term idea. Arrow colors: green = good idea, red = threat/problem, blue = plan or target, yellow = key piece. Highlight key squares (weak squares, outposts, hanging pieces). Captions are 1-2 sentences.`;

// --------------------------------------------------------------------------

// Providers that failed in a way that won't fix itself (bad key) are skipped until restart.
const disabled = new Map<AIProvider, string>();

export function aiStatus(): { providers: AIProvider[] } {
  return { providers: aiProviders().filter((p) => !disabled.has(p)) };
}

function profileContext(profile: PlayerProfile | null, tags: string[]) {
  if (!profile) return null;
  const topTags = Object.entries(profile.mistakeTags)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  return {
    gamesOnRecord: profile.games,
    reviewedGames: profile.reviewedGames,
    patternHistory: Object.fromEntries(tags.map((t) => [t, profile.mistakeTags[t] ?? 0])),
    mostCommonMistakePatterns: Object.fromEntries(topTags),
    timeTroubleRate: profile.time.timeTroubleRate,
    lossesOnTime: profile.time.lossesOnTime,
    topOpenings: profile.openings.slice(0, 5).map((o) => `${o.name} as ${o.color === "w" ? "White" : "Black"}: ${o.games} games, ${o.wins}W/${o.draws}D/${o.losses}L`),
  };
}

function buildPrompt(game: Game, a: PlyAnalysis, f: MoveFacts, profile: PlayerProfile | null): string {
  const mover = f.mover === "w" ? "White" : "Black";
  const recent = game.plies
    .slice(Math.max(0, f.ply - 7), f.ply - 1)
    .map((p) => `${p.moveNumber}${p.color === "w" ? "." : "..."} ${p.san}`)
    .join(" ");
  const payload = {
    game: {
      opening: game.opening,
      timeControl: game.timeControl,
      playerColor: mover,
      recentMoves: recent,
    },
    moment: {
      move: `${game.plies[f.ply - 1].moveNumber}${f.mover === "w" ? "." : "..."} ${f.played.san}`,
      classification: a.classification,
      winChanceLostPercentPoints: a.winLoss,
      phase: f.phase,
      timeSpentSeconds: f.timeSpent,
      clockLeftSeconds: f.clockAfter,
      engineBestMove: a.bestSan,
      opponentBestReply: f.played.allowsThreat,
      threatFacts: f.played.threatNotes,
      piecesLeftHanging: f.played.leftHanging.map((h) => `${NAME[h.piece]} on ${h.square}`),
      wasCapture: f.played.isCapture,
      wasTrade: f.played.isTrade,
      // The opponent's previous move was a mistake and this move let it go unpunished.
      opponentJustErred: f.opponentGift
        ? { theirMove: f.opponentGift.san, winChanceTheyGaveAway: f.opponentGift.winChanceGiven, punishingMove: a.bestSan }
        : null,
    },
    positionBeforeMove: {
      fen: f.before.fen,
      you: summarizeSide(f.before[f.mover]),
      opponent: summarizeSide(f.before[f.mover === "w" ? "b" : "w"]),
      openFiles: f.before.openFiles,
    },
    lines: f.lines.map((l) => ({
      label: l.label,
      moves: l.sanLine.join(" "),
      length: l.sanLine.length,
      evalForYou: l.mate !== null ? `mate in ${Math.abs(l.mate)} ${l.mate > 0 ? "for you" : "against you"}` : l.evalCp !== null ? `${(l.evalCp / 100).toFixed(2)} pawns` : null,
      verifiedFacts: l.notes,
    })),
    detectedPatterns: f.tags,
    player: profileContext(profile, f.tags),
  };
  return `Explain this moment from my game. Data (all verified by code or engine):\n\n${JSON.stringify(payload, null, 1)}`;
}

// --------------------------------------------------------------------------
// Validation: anything the model says that we can check, we check.

const SQUARE = /^[a-h][1-8]$/;
export const PIECE_MOVE = /\b(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|O-O(?:-O)?)[+#]?/g;

function cleanDemo(demo: DemoStep[], f: MoveFacts): DemoStep[] {
  const len = (line: DemoStep["line"]) => f.lines.find((l) => l.label === line)?.sanLine.length ?? 0;
  return demo
    .filter((d) => len(d.line) > 0)
    .map((d) => ({
      ...d,
      plies: Math.max(0, Math.min(len(d.line), Math.round(d.plies))),
      highlight: d.highlight.filter((s) => SQUARE.test(s)),
      arrows: d.arrows.filter((ar) => SQUARE.test(ar.from) && SQUARE.test(ar.to) && ar.from !== ar.to),
    }));
}

function unverifiedMoves(text: string, game: Game, f: MoveFacts): string[] {
  const known = new Set<string>();
  const add = (s: string) => known.add(s.replace(/[+#!?]/g, ""));
  game.plies.forEach((p) => add(p.san));
  f.lines.forEach((l) => l.sanLine.forEach(add));
  const found = text.match(PIECE_MOVE) ?? [];
  return [...new Set(found.map((m) => m.replace(/[+#]/g, "")).filter((m) => !known.has(m)))];
}

// --------------------------------------------------------------------------

export async function explainWithClaude(
  game: Game,
  a: PlyAnalysis,
  f: MoveFacts,
  profile: PlayerProfile | null,
): Promise<Explanation> {
  const client = new Anthropic();
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: betaZodOutputFormat(ExplanationSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: buildPrompt(game, a, f, profile) }],
  });
  if (response.stop_reason === "refusal") throw new Error("Claude declined to explain this position");
  const out = response.parsed_output;
  if (!out) throw new Error(`Could not parse Claude's explanation (stop_reason: ${response.stop_reason})`);
  return finish(game, f, out, "claude", response.model);
}

export async function explainWithGemini(
  game: Game,
  a: PlyAnalysis,
  f: MoveFacts,
  profile: PlayerProfile | null,
): Promise<Explanation> {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const input = buildPrompt(game, a, f, profile);
  let lastError: unknown;
  for (const model of GEMINI_MODELS) {
    try {
      const interaction = await ai.interactions.create(
        {
          model,
          system_instruction: SYSTEM,
          input,
          response_format: { type: "text", mime_type: "application/json", schema: z.toJSONSchema(ExplanationSchema) },
          store: false,
        },
        // Free-tier models can stall under load; give up and try the next one.
        { maxRetries: 0, timeout: 30_000 },
      );
      const raw = interaction.output_text;
      if (!raw) throw new Error("Gemini returned no text");
      const parsed = ExplanationSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) throw new Error(`Gemini's explanation did not match the schema: ${parsed.error.message}`);
      return finish(game, f, parsed.data, "gemini", model);
    } catch (e) {
      lastError = e;
      const msg = e instanceof Error ? e.message : String(e);
      if (!/\b(503|429)\b|high demand|overloaded|unavailable|resource.?exhausted|quota|timed? ?out|timeout|abort/i.test(msg)) throw e;
    }
  }
  throw lastError;
}

export async function explainWithOllama(
  game: Game,
  a: PlyAnalysis,
  f: MoveFacts,
  profile: PlayerProfile | null,
): Promise<Explanation> {
  let res: Response;
  try {
    res = await fetch(`${OLLAMA_HOST}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: buildPrompt(game, a, f, profile) },
        ],
        format: z.toJSONSchema(ExplanationSchema),
        stream: false,
        think: false,
        options: { temperature: 0.3, num_ctx: 8192 },
      }),
      // A small model on a laptop is slow but should not hang forever.
      signal: AbortSignal.timeout(180_000),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(/fetch failed|ECONNREFUSED/i.test(msg) ? "local model is not running (start it with `ollama serve`)" : msg);
  }
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as { message?: { content?: string } };
  const raw = body.message?.content;
  if (!raw) throw new Error("local model returned no text");
  const parsed = ExplanationSchema.safeParse(JSON.parse(raw));
  if (!parsed.success) throw new Error(`local model's explanation did not match the schema: ${parsed.error.message}`);
  // A small local model is good at wording but unreliable at board choreography and counting,
  // so the walkthrough and the pattern note come from the verified rules coach instead.
  const rules = explainWithRules(game, a, f, profile);
  return finish(game, f, { ...parsed.data, demo: rules.demo, personalNote: rules.personalNote }, "ollama", OLLAMA_MODEL);
}

function finish(game: Game, f: MoveFacts, out: z.infer<typeof ExplanationSchema>, source: AIProvider, model: string): Explanation {
  const text = [out.headline, out.whatWentWrong, out.whyBestIsBetter, out.theIdea, out.lesson, out.personalNote ?? "", ...out.demo.map((d) => d.caption)].join(" ");
  return {
    ply: f.ply,
    source,
    ...out,
    demo: cleanDemo(out.demo, f),
    tags: f.tags,
    unverifiedMoves: unverifiedMoves(text, game, f),
    model,
  };
}

// --------------------------------------------------------------------------
// Deterministic fallback: no AI, built only from facts. Always available.

const IDEAS: Record<string, { idea: string; lesson: string }> = {
  "hung-piece": {
    idea: "Before every move, look at what your move leaves undefended, not just what it attacks.",
    lesson: "Blunder check: after choosing a move, ask \"what can my opponent capture now?\" for every piece you own.",
  },
  "missed-tactic": {
    idea: "The position contained a forcing sequence that won material. Forcing moves (checks, captures, threats) come first.",
    lesson: "Each move, scan checks, captures, and threats for yourself before settling on a quiet move.",
  },
  "allowed-tactic": {
    idea: "Your move gave the opponent a forcing reply that wins material.",
    lesson: "Ask \"what is my opponent's most forcing reply?\" before you let go of the piece.",
  },
  "missed-punish": {
    idea: "Your opponent's last move was a mistake. Their move changed the position: something became loose, or a forcing line appeared.",
    lesson: "After every opponent move, ask \"what did that move change, and what does it allow me?\" before you go back to your own plan.",
  },
  "missed-mate": { idea: "There was a forced checkmate available.", lesson: "When the enemy king is exposed, calculate every check first." },
  "allowed-mate": { idea: "This move allowed a forced mate.", lesson: "When your king is short of defenders, check every enemy check before moving." },
  "premature-trade": {
    idea: "Trading pieces changes the character of the position; it should help you, not just simplify.",
    lesson: "Before trading, ask which side benefits from the resulting position, and whether a stronger move keeps the tension.",
  },
  "king-safety": {
    idea: "The best move keeps your king safer (pawn cover, castling, fewer open files near the king).",
    lesson: "Don't loosen the pawns in front of your king without a concrete reason.",
  },
  "pawn-structure": {
    idea: "The difference is in the pawns: the best line leaves you with a healthier structure, which matters more and more as pieces come off.",
    lesson: "Pawns can't move backward. Before a pawn move or capture, picture the structure you'll have in the endgame.",
  },
  "center-control": {
    idea: "The best move fights for the central squares (d4, e4, d5, e5), which gives your pieces more room and the opponent's less.",
    lesson: "When in doubt, improve your grip on the center.",
  },
  "passive-pieces": {
    idea: "The best move keeps your pieces active, with far more useful moves available.",
    lesson: "Prefer moves that increase the activity of your worst piece.",
  },
  development: { idea: "Getting pieces off the back rank matters more than early material or side quests.", lesson: "In the opening: develop, castle, connect rooks." },
  "dark-square-weakness": {
    idea: "Without your dark-squared bishop, holes on dark squares become permanent outposts for the opponent.",
    lesson: "If you trade off a bishop, keep your pawns guarding the squares that bishop used to cover.",
  },
  "light-square-weakness": {
    idea: "Without your light-squared bishop, holes on light squares become permanent outposts for the opponent.",
    lesson: "If you trade off a bishop, keep your pawns guarding the squares that bishop used to cover.",
  },
  positional: {
    idea: "The difference here is positional: the engine prefers a move that improves your position over the long run.",
    lesson: "When there is no tactic, find your worst piece and improve it.",
  },
};

export function explainWithRules(game: Game, a: PlyAnalysis, f: MoveFacts, profile: PlayerProfile | null): Explanation {
  const played = f.lines.find((l) => l.label === "played")!;
  const best = f.lines.find((l) => l.label === "best");
  const mainTag = f.tags.find((t) => IDEAS[t]) ?? "positional";
  const { idea, lesson } = IDEAS[mainTag];

  const wrong: string[] = [];
  if (f.opponentGift)
    wrong.push(`Your opponent's ${f.opponentGift.san} was a mistake that gave you ${f.opponentGift.winChanceGiven}% win chance, and ${f.played.san} let it go.`);
  if (f.played.threatNotes.length) wrong.push(`After ${f.played.san}, ${f.played.threatNotes.join("; ")}.`);
  if (f.played.leftHanging.length)
    wrong.push(`It leaves ${f.played.leftHanging.map((h) => `your ${NAME[h.piece]} on ${h.square}`).join(" and ")} under-defended.`);
  const swing = played.notes.find((n) => n.startsWith("After this line"));
  if (swing) wrong.push(swing.replace("After this line", "In the engine's continuation,") + ".");
  if (!wrong.length) wrong.push(`${f.played.san} lets your opponent improve with ${f.played.allowsThreat ?? "their best reply"}.`);

  const why: string[] = [];
  if (best) {
    why.push(`${best.firstMove} was the engine's choice (line: ${best.sanLine.join(" ")}).`);
    // Keep only facts that favour the mover: their gains, or the opponent's problems.
    const me = f.mover === "w" ? "White" : "Black";
    const bad = /isolated|doubled|loses pawn cover|no longer has|loses the|loses .* material/;
    const facts = best.notes
      .filter((n) => !n.startsWith("Center control") && !/captures|gives check/.test(n))
      .filter((n) => (n.startsWith(me) || n.startsWith("After this line " + me) ? !bad.test(n) : bad.test(n)))
      .slice(0, 3);
    if (facts.length) why.push(facts.join("; ") + ".");
  }

  let personalNote: string | null = null;
  const prior = profile?.mistakeTags[mainTag] ?? 0;
  if (profile && prior >= 2) personalNote = `This "${mainTag.replace(/-/g, " ")}" pattern has come up ${prior} times in your reviewed games.`;

  const arrow = (u: string | undefined, color: DemoStep["arrows"][number]["color"]) =>
    u ? [{ from: u.slice(0, 2), to: u.slice(2, 4), color }] : [];
  const playedTail = played.notes.find((n) => n.startsWith("After this line"));
  const demo: DemoStep[] = [
    {
      line: "played",
      plies: 1,
      caption: `You played ${f.played.san}. Now look at ${played.sanLine[1] ?? "the reply"} (red): ${f.played.threatNotes[0] ?? "it is your opponent's best answer"}.`,
      highlight: f.played.leftHanging.map((h) => h.square),
      arrows: arrow(played.uciLine[1], "red"),
    },
  ];
  if (played.sanLine.length > 2)
    demo.push({
      line: "played",
      plies: played.sanLine.length,
      caption: `How it plays out: ${played.sanLine.join(" ")}.${playedTail ? " " + playedTail.replace("After this line", "In the end") + "." : ""}`,
      highlight: [],
      arrows: [],
    });
  if (best) {
    demo.push({
      line: "best",
      plies: 0,
      caption: `Back to the position before your move. The engine wants ${best.firstMove} (green).`,
      highlight: [],
      arrows: arrow(best.uciLine[0], "green"),
    });
    const bestTail = best.notes.find((n) => n.startsWith("After this line"));
    demo.push({
      line: "best",
      plies: best.sanLine.length,
      caption: `The engine's continuation: ${best.sanLine.join(" ")}.${bestTail ? " " + bestTail.replace("After this line", "In the end") + "." : ""}`,
      highlight: [],
      arrows: [],
    });
  }

  return {
    ply: f.ply,
    source: "rules",
    headline: `${f.played.san} was ${a.classification === "inaccuracy" ? "an" : "a"} ${a.classification}. ${a.bestSan} was stronger.`,
    whatWentWrong: wrong.join(" "),
    whyBestIsBetter: why.join(" ") || "The engine prefers another move here.",
    theIdea: idea,
    lesson,
    personalNote,
    demo,
    tags: f.tags,
    unverifiedMoves: [],
  };
}

type Runner = (game: Game, a: PlyAnalysis, f: MoveFacts, profile: PlayerProfile | null) => Promise<Explanation>;
const RUNNERS: Record<AIProvider, Runner> = {
  gemini: explainWithGemini,
  ollama: explainWithOllama,
  claude: explainWithClaude,
};

export async function explain(
  game: Game,
  a: PlyAnalysis,
  f: MoveFacts,
  profile: PlayerProfile | null,
  opts: { useAI: boolean },
): Promise<{ explanation: Explanation; aiError: string | null }> {
  const errors: string[] = [];
  if (opts.useAI) {
    for (const provider of aiStatus().providers) {
      try {
        return { explanation: await RUNNERS[provider](game, a, f, profile), aiError: null };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        // Missing or bad credentials won't fix themselves mid-session: stop retrying that provider.
        if (provider !== "ollama" && (e instanceof Anthropic.AuthenticationError || /api key|apiKey|credentials|authentication|permission_denied|unauthenticated|\b40[13]\b/i.test(msg))) {
          disabled.set(provider, provider === "gemini"
            ? "Gemini rejected the API key. Check GEMINI_API_KEY in .env.local, then restart."
            : "No Anthropic credentials found. Run `ant auth login` or set ANTHROPIC_API_KEY in .env.local, then restart.");
        }
        errors.push(`${provider}: ${disabled.get(provider) ?? msg.slice(0, 200)}`);
      }
    }
    for (const [p, why] of disabled) if (!errors.some((e) => e.startsWith(p))) errors.push(`${p}: ${why}`);
  }
  return { explanation: explainWithRules(game, a, f, profile), aiError: errors.length ? errors.join(" · ") : null };
}

// --------------------------------------------------------------------------
// Generic structured answer from the first available coach (used by the opening lab).
// Same provider order and fallbacks as explain(); the caller validates the content.

export async function askCoachJson<T>(
  system: string,
  input: string,
  schema: z.ZodType<T>,
): Promise<{ data: T; source: AIProvider; model: string }> {
  const errors: string[] = [];
  for (const provider of aiStatus().providers) {
    try {
      if (provider === "gemini") {
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        let last: unknown;
        for (const model of GEMINI_MODELS) {
          try {
            const it = await ai.interactions.create(
              { model, system_instruction: system, input, response_format: { type: "text", mime_type: "application/json", schema: z.toJSONSchema(schema) }, store: false },
              { maxRetries: 0, timeout: 40_000 },
            );
            const parsed = schema.safeParse(JSON.parse(it.output_text ?? ""));
            if (!parsed.success) throw new Error(`Gemini's answer did not match the schema: ${parsed.error.message}`);
            return { data: parsed.data, source: "gemini", model };
          } catch (e) {
            last = e;
            const msg = e instanceof Error ? e.message : String(e);
            if (!/\b(503|429)\b|high demand|overloaded|unavailable|resource.?exhausted|quota|timed? ?out|timeout|abort/i.test(msg)) throw e;
          }
        }
        throw last;
      }
      if (provider === "ollama") {
        const res = await fetch(`${OLLAMA_HOST}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: OLLAMA_MODEL,
            messages: [{ role: "system", content: system }, { role: "user", content: input }],
            format: z.toJSONSchema(schema), stream: false, think: false, options: { temperature: 0.3, num_ctx: 8192 },
          }),
          signal: AbortSignal.timeout(180_000),
        }).catch((e) => {
          const msg = e instanceof Error ? e.message : String(e);
          throw new Error(/fetch failed|ECONNREFUSED/i.test(msg) ? "local model is not running (start it with `ollama serve`)" : msg);
        });
        if (!res.ok) throw new Error(`Ollama ${res.status}: ${(await res.text()).slice(0, 200)}`);
        const body = (await res.json()) as { message?: { content?: string } };
        const parsed = schema.safeParse(JSON.parse(body.message?.content ?? ""));
        if (!parsed.success) throw new Error(`local model's answer did not match the schema: ${parsed.error.message}`);
        return { data: parsed.data, source: "ollama", model: OLLAMA_MODEL };
      }
      const client = new Anthropic();
      const response = await client.beta.messages.parse({
        model: MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        thinking: { type: "adaptive" },
        output_config: { effort: "medium", format: betaZodOutputFormat(schema) },
        system,
        messages: [{ role: "user", content: input }],
      });
      if (!response.parsed_output) throw new Error(`Could not parse Claude's answer (stop_reason: ${response.stop_reason})`);
      return { data: response.parsed_output as T, source: "claude", model: response.model };
    } catch (e) {
      errors.push(`${provider}: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
    }
  }
  throw new Error(errors.length ? errors.join(" · ") : "No AI coach is configured");
}

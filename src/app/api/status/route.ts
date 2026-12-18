import { aiStatus, GEMINI_MODELS, OLLAMA_HOST, OLLAMA_MODEL } from "@/lib/explain";
import { DEMO } from "@/lib/demo";
import { listPlayers } from "@/lib/store";

// Home page status: local players and which (free) AI coaches are ready.
export async function GET() {
  const providers = aiStatus().providers;
  let ollamaUp = false;
  if (providers.includes("ollama")) {
    try {
      const r = await fetch(`${OLLAMA_HOST}/api/tags`, { signal: AbortSignal.timeout(1200) });
      const body = (await r.json()) as { models?: { name: string }[] };
      ollamaUp = r.ok && !!body.models?.some((m) => m.name === OLLAMA_MODEL);
    } catch {
      ollamaUp = false;
    }
  }
  return Response.json({
    demo: DEMO,
    players: await listPlayers(),
    ai: providers.map((p) => ({
      provider: p,
      model: p === "gemini" ? GEMINI_MODELS[0] : p === "ollama" ? OLLAMA_MODEL : "claude",
      ready: p === "ollama" ? ollamaUp : true,
    })),
  });
}

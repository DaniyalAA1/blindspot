// Newline-delimited JSON streaming for long jobs (imports, analysis).
export function ndjsonStream(run: (send: (obj: unknown) => void) => Promise<void>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      try {
        await run(send);
      } catch (e) {
        send({ type: "error", message: e instanceof Error ? e.message : String(e) });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" } });
}

export function bad(message: string, status = 400): Response {
  return Response.json({ error: message }, { status });
}

export function cleanUsername(u: unknown): string | null {
  if (typeof u !== "string") return null;
  const s = u.trim().toLowerCase();
  // A chess.com username, or a Lichess one with the "@lichess" suffix (players.ts).
  return /^[a-z0-9_-]{2,40}(@lichess)?$/.test(s) ? s : null;
}

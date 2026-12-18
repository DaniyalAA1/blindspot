// Lesson examples are what the player studies, so they should rest on a full-depth review. Games the
// whole-history review covered at quick depth are re-reviewed at full depth here, in the background,
// one at a time. A re-review can change or remove the mistake; the next lessons load picks that up.
import { DEMO } from "./demo";
import { BACKFILL_DEPTH } from "./backfillPlan";
import { analyzeAndTag, rebuildProfile } from "./profile";
import { loadAnalysis, loadGame } from "./store";

type Queue = { pending: Set<string>; running: boolean };
const queues: Map<string, Queue> =
  ((globalThis as { __blindspotConfirm?: Map<string, Queue> }).__blindspotConfirm ??= new Map());

const queueOf = (username: string) => {
  const k = username.toLowerCase();
  let q = queues.get(k);
  if (!q) queues.set(k, (q = { pending: new Set(), running: false }));
  return q;
};

/** Games still waiting for (or in) their full-depth re-review. */
export const confirming = (username: string) => queueOf(username).pending.size;

export async function confirmExamples(username: string, gameIds: string[]): Promise<void> {
  if (DEMO) return; // the demo serves only the bundled reviews
  const q = queueOf(username);
  for (const id of gameIds) q.pending.add(id);
  if (q.running) return;
  q.running = true;
  let changed = 0;
  try {
    for (const id of q.pending) {
      try {
        const [game, analysis] = await Promise.all([loadGame(username, id), loadAnalysis(username, id)]);
        if (game && analysis && analysis.depth <= BACKFILL_DEPTH) {
          await analyzeAndTag(username, game, undefined, { rebuild: false });
          changed++;
        }
      } catch (e) {
        console.error("confirm example", id, e);
      } finally {
        q.pending.delete(id);
      }
    }
    if (changed) await rebuildProfile(username);
  } finally {
    q.running = false;
  }
}

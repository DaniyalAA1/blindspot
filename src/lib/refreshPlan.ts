// Auto-refresh after import, pure part: given what the player has built so far, decide what is out
// of date. Only things the player already uses are refreshed; nothing new is scanned uninvited.

export type RefreshTask =
  | { kind: "analyze"; gameId: string; label: string }
  | { kind: "clock"; games: number; label: string }
  | { kind: "opening"; color: "w" | "b"; family: string; label: string };

export interface RefreshInputs {
  games: { id: string; endTime: number; mine: boolean; plies: number }[]; // endTime in unix seconds
  analyzedIds: string[];
  reports: { color: "w" | "b"; family: string; games: number; version: number }[];
  openingGames: Record<string, number>; // `${color}|${family}` -> games in that opening now
  openingVersion: number;
  clock: { version: number; createdAt: number; gamesScanned: number } | null;
  clockVersion: number;
}

export const MAX_NEW_ANALYSES = 5;

export function planRefresh(x: RefreshInputs): RefreshTask[] {
  const tasks: RefreshTask[] = [];
  const analyzed = new Set(x.analyzedIds);

  // 1. Engine-review the newest games the player hasn't reviewed (if they review games at all):
  // fresh mistakes become tomorrow's training positions.
  if (analyzed.size) {
    const recent = [...x.games].filter((g) => g.mine && g.plies >= 20).sort((a, b) => b.endTime - a.endTime).slice(0, 15);
    for (const g of recent.filter((g) => !analyzed.has(g.id)).slice(0, MAX_NEW_ANALYSES)) {
      tasks.push({ kind: "analyze", gameId: g.id, label: "Review a new game" });
    }
  }

  // 2. The clock report, if it was built, when it is older than the newest game or its format changed.
  const newest = Math.max(0, ...x.games.map((g) => g.endTime)) * 1000;
  if (x.clock && (x.clock.version !== x.clockVersion || x.clock.createdAt < newest)) {
    tasks.push({ kind: "clock", games: x.clock.gamesScanned >= 300 ? 500 : 200, label: "Re-judge your long thinks" });
  }

  // 3. Scanned openings with new games in them (or an old report format).
  for (const r of x.reports) {
    const now = x.openingGames[`${r.color}|${r.family}`];
    if (!now) continue;
    if (r.version !== x.openingVersion || r.games !== now) {
      tasks.push({ kind: "opening", color: r.color, family: r.family, label: `Rescan ${r.family} as ${r.color === "w" ? "White" : "Black"}` });
    }
  }
  return tasks;
}

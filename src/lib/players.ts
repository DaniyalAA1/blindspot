// A player key names one account on one site. chess.com accounts keep their plain username (as before);
// Lichess accounts are "<name>@lichess". Neither site allows "@" in usernames, so keys never collide.
export type Site = "chesscom" | "lichess";

export const LICHESS_SUFFIX = "@lichess";

export function siteOf(key: string): Site {
  return key.endsWith(LICHESS_SUFFIX) ? "lichess" : "chesscom";
}

/** The username on its site. */
export function accountOf(key: string): string {
  return key.endsWith(LICHESS_SUFFIX) ? key.slice(0, -LICHESS_SUFFIX.length) : key;
}

export function playerKey(account: string, site: Site): string {
  const a = account.trim().toLowerCase();
  return site === "lichess" ? a + LICHESS_SUFFIX : a;
}

export const SITE_NAME: Record<Site, string> = { chesscom: "chess.com", lichess: "Lichess" };

import type { NextRequest } from "next/server";
import { bad, cleanUsername } from "@/lib/http";
import { rebuildProfile } from "@/lib/profile";
import { loadProfile } from "@/lib/store";

export async function GET(req: NextRequest) {
  const username = cleanUsername(req.nextUrl.searchParams.get("username"));
  if (!username) return bad("Missing username");
  return Response.json((await loadProfile(username)) ?? (await rebuildProfile(username)));
}

import { Suspense } from "react";
import PlayerClient from "@/components/PlayerClient";

type Params = Promise<{ username: string }>;

async function Player({ params }: { params: Params }) {
  const { username } = await params;
  return <PlayerClient username={decodeURIComponent(username).toLowerCase()} />;
}

export default function PlayerPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<div className="p-8 text-zinc-400">Loading…</div>}>
      <Player params={params} />
    </Suspense>
  );
}

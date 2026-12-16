import { Suspense } from "react";
import OpeningLab from "@/components/OpeningLab";

type Params = Promise<{ username: string }>;

async function Lab({ params }: { params: Params }) {
  const { username } = await params;
  return <OpeningLab username={decodeURIComponent(username).toLowerCase()} />;
}

export default function OpeningsPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<div className="p-8 text-zinc-400">Loading your openings…</div>}>
      <Lab params={params} />
    </Suspense>
  );
}

import { Suspense } from "react";
import DrillsClient from "@/components/DrillsClient";

type Params = Promise<{ username: string }>;

async function Page({ params }: { params: Params }) {
  const { username } = await params;
  return <DrillsClient username={decodeURIComponent(username).toLowerCase()} />;
}

export default function DrillsPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<div className="p-8 text-zinc-400">Sorting your positions into decks…</div>}>
      <Page params={params} />
    </Suspense>
  );
}

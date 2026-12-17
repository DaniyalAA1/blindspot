import { Suspense } from "react";
import ProgressClient from "@/components/ProgressClient";

type Params = Promise<{ username: string }>;

async function Page({ params }: { params: Params }) {
  const { username } = await params;
  return <ProgressClient username={decodeURIComponent(username).toLowerCase()} />;
}

export default function ProgressPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<div className="p-8 text-zinc-400">Counting your games…</div>}>
      <Page params={params} />
    </Suspense>
  );
}

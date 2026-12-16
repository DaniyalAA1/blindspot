import { Suspense } from "react";
import TrainingClient from "@/components/TrainingClient";

type Params = Promise<{ username: string }>;

async function Lab({ params }: { params: Params }) {
  const { username } = await params;
  return <TrainingClient username={decodeURIComponent(username).toLowerCase()} />;
}

export default function TrainPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<div className="p-8 text-zinc-400">Building your session…</div>}>
      <Lab params={params} />
    </Suspense>
  );
}

import { Suspense } from "react";
import ClockLab from "@/components/ClockLab";

type Params = Promise<{ username: string }>;

async function Lab({ params }: { params: Params }) {
  const { username } = await params;
  return <ClockLab username={decodeURIComponent(username).toLowerCase()} />;
}

export default function ClockPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<div className="p-8 text-zinc-400">Loading your clock data…</div>}>
      <Lab params={params} />
    </Suspense>
  );
}

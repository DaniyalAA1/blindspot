import { Suspense } from "react";
import LessonsClient from "@/components/LessonsClient";

type Params = Promise<{ username: string }>;

async function Page({ params }: { params: Params }) {
  const { username } = await params;
  return <LessonsClient username={decodeURIComponent(username).toLowerCase()} />;
}

export default function LessonsPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<div className="p-8 text-zinc-400">Finding your lessons…</div>}>
      <Page params={params} />
    </Suspense>
  );
}

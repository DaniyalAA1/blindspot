import { Suspense } from "react";
import ReviewClient from "@/components/ReviewClient";

type Params = Promise<{ username: string; id: string }>;

async function Review({ params }: { params: Params }) {
  const { username, id } = await params;
  return <ReviewClient username={decodeURIComponent(username).toLowerCase()} id={decodeURIComponent(id)} />;
}

export default function ReviewPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<div className="p-8 text-zinc-400">Loading game…</div>}>
      <Review params={params} />
    </Suspense>
  );
}

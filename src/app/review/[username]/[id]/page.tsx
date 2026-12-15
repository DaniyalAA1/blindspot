import ReviewClient from "@/components/ReviewClient";

export default async function ReviewPage({ params }: { params: Promise<{ username: string; id: string }> }) {
  const { username, id } = await params;
  return <ReviewClient username={decodeURIComponent(username).toLowerCase()} id={decodeURIComponent(id)} />;
}

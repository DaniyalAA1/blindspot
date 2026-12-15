import PlayerClient from "@/components/PlayerClient";

export default async function PlayerPage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  return <PlayerClient username={decodeURIComponent(username).toLowerCase()} />;
}

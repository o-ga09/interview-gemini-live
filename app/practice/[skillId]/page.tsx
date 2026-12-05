import { PracticeClient } from "./_components/practice-client";

export const metadata = { title: "練習" };

export default async function Page({ params }: { params: Promise<{ skillId: string }> }) {
  const { skillId } = await params;
  return <PracticeClient skillId={skillId} />;
}

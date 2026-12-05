import { ReviewClient } from "../_components/review-client";

export const metadata = { title: "振り返り" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReviewClient sessionId={id} />;
}

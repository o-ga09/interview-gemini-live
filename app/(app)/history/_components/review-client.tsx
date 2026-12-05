"use client";

import { ResourceView } from "@/components/common/resource-view";
import { useSessionDetail } from "@/hooks/use-session-detail";
import { ReviewView } from "./review-view";

/** S-6 振り返り: セッションを取得してから評価と文字起こしを出す。 */
export function ReviewClient({ sessionId }: { sessionId: string }) {
  const session = useSessionDetail(sessionId);
  return (
    <ResourceView resource={session}>
      {(data) => <ReviewView data={data} onChanged={session.reload} />}
    </ResourceView>
  );
}

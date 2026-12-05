"use client";

import { PageHeader } from "@/components/common/page-header";
import { ResourceView } from "@/components/common/resource-view";
import { Stack } from "@/components/common/stack";
import { useSessionSummaries } from "@/hooks/use-session-summaries";
import { HistoryList } from "./history-list";

/** S-7 履歴: 過去セッションの一覧。 */
export function HistoryClient() {
  const sessions = useSessionSummaries();
  return (
    <Stack gap="xl">
      <PageHeader
        title="履歴"
        description="過去のセッションの文字起こしと評価を、いつでも見返せます。あなただけが閲覧できます。"
      />
      <ResourceView resource={sessions}>
        {(rows) => <HistoryList rows={rows} onDeleted={sessions.reload} />}
      </ResourceView>
    </Stack>
  );
}

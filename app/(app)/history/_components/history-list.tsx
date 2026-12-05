"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { EmptyState } from "@/components/common/empty-state";
import { InlineField } from "@/components/common/inline-field";
import { Stack } from "@/components/common/stack";
import { SessionTable } from "@/components/features/session/session-table";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button-link";
import { Select } from "@/components/ui/select";
import { useDeleteSession } from "@/hooks/use-delete-session";
import { type SessionSummary, filterBySkill, skillFilterOptions } from "@/lib/session-view";

export type HistoryListProps = {
  rows: ReadonlyArray<SessionSummary>;
  /** 削除できたら一覧を取り直す */
  onDeleted: () => void;
};

const ALL = "";

/** 履歴の絞り込みと一覧、削除の確認。 */
export function HistoryList({ rows, onDeleted }: HistoryListProps) {
  const router = useRouter();
  const [skillId, setSkillId] = useState(ALL);
  const deletion = useDeleteSession(onDeleted);

  if (rows.length === 0) {
    return (
      <EmptyState
        title="まだセッションがありません"
        description="練習を終えると、文字起こしと評価がここに残ります。"
        action={<ButtonLink href="/skills">練習を始める</ButtonLink>}
      />
    );
  }

  const shown = filterBySkill(rows, skillId === ALL ? null : skillId);

  return (
    <Stack gap="lg">
      <InlineField label="面接官で絞り込み">
        <Select value={skillId} onChange={(e) => setSkillId(e.target.value)}>
          <option value={ALL}>すべて</option>
          {skillFilterOptions(rows).map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </Select>
      </InlineField>

      {deletion.error ? (
        <Alert tone="danger" title="削除できませんでした。">
          {deletion.error}
        </Alert>
      ) : null}

      {shown.length === 0 ? (
        <EmptyState
          title="該当するセッションはありません"
          description="絞り込みを変えてみてください。"
        />
      ) : (
        <SessionTable
          rows={shown}
          onOpen={(id) => router.push(`/history/${id}`)}
          onDelete={deletion.ask}
        />
      )}

      <ConfirmDialog
        open={deletion.open}
        title="このセッションを削除しますか?"
        description="文字起こしと評価が消えます。元に戻せません。"
        onConfirm={deletion.confirm}
        onCancel={deletion.cancel}
      />
    </Stack>
  );
}

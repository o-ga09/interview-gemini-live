"use client";

import { PageHeader } from "@/components/common/page-header";
import { ResourceView } from "@/components/common/resource-view";
import { Stack } from "@/components/common/stack";
import { SkillTransferActions } from "@/components/features/skill/skill-transfer-actions";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button-link";
import { useSkillTransfer } from "@/hooks/use-skill-transfer";
import { useSkills } from "@/hooks/use-skills";
import { SkillsBrowser } from "./skills-browser";

/** S-3 スキル選択: 標準・自作スキルの一覧とプレビュー。自作スキルのバックアップ(エクスポート/インポート)もここ。 */
export function SkillsClient() {
  const skills = useSkills();
  const transfer = useSkillTransfer();
  return (
    <Stack gap="xl">
      <PageHeader
        title="面接官スキルを選ぶ"
        description="面接官のタイプ・質問の観点・評価基準をまとめたものがスキルです。"
        actions={
          <>
            <SkillTransferActions
              disabled={transfer.pending}
              onExport={transfer.exportSkills}
              onImport={transfer.importSkills}
            />
            <ButtonLink href="/skills/new" variant="secondary">
              + スキルを新規作成
            </ButtonLink>
          </>
        }
      />
      {transfer.notice ? <Alert tone="info" role="status" title={transfer.notice} /> : null}
      {transfer.error ? (
        <Alert tone="danger" title="スキルを書き出し・取り込みできませんでした。">
          {transfer.error}
        </Alert>
      ) : null}
      <ResourceView resource={skills}>{(list) => <SkillsBrowser skills={list} />}</ResourceView>
    </Stack>
  );
}

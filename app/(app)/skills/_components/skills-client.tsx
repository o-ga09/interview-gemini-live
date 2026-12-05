"use client";

import { PageHeader } from "@/components/common/page-header";
import { ResourceView } from "@/components/common/resource-view";
import { Stack } from "@/components/common/stack";
import { useSkills } from "@/hooks/use-skills";
import { ButtonLink } from "@/components/ui/button-link";
import { SkillsBrowser } from "./skills-browser";

/** S-3 スキル選択: 標準・自作スキルの一覧とプレビュー。 */
export function SkillsClient() {
  const skills = useSkills();
  return (
    <Stack gap="xl">
      <PageHeader
        title="面接官スキルを選ぶ"
        description="面接官のタイプ・質問の観点・評価基準をまとめたものがスキルです。"
        actions={
          <ButtonLink href="/skills/new" variant="secondary">
            + スキルを新規作成
          </ButtonLink>
        }
      />
      <ResourceView resource={skills}>{(list) => <SkillsBrowser skills={list} />}</ResourceView>
    </Stack>
  );
}

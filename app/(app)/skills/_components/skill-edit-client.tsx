"use client";

import { ResourceView } from "@/components/common/resource-view";
import { useSkill } from "@/hooks/use-skill";
import type { SkillEditorMode } from "@/hooks/use-skill-editor";
import { SkillEditor } from "./skill-editor";

export type SkillEditClientProps = {
  /** 編集・複製の元になるスキル。新規作成なら null */
  sourceId: string | null;
  mode: SkillEditorMode;
};

/** S-4 スキル編集: 元のスキルを取得してから編集フォームを出す。 */
export function SkillEditClient({ sourceId, mode }: SkillEditClientProps) {
  const skill = useSkill(sourceId);
  return (
    <ResourceView resource={skill}>
      {(data) => <SkillEditor skill={data} mode={mode} />}
    </ResourceView>
  );
}

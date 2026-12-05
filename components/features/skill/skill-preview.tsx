import type { ReactNode } from "react";
import { DescriptionList } from "@/components/common/description-list";
import { Badge } from "@/components/ui/badge";
import type { SkillView } from "@/lib/skill-definition";
import { formatRequirements } from "@/lib/skill-definition";
import { CriteriaWeightList } from "./criteria-weight-list";
import { TopicList } from "./topic-list";

export type SkillPreviewProps = {
  skill: SkillView;
  /** 下部の操作(「この面接官で練習を始める」「編集」など) */
  actions: ReactNode;
};

/** スキル選択画面の右側プレビュー(人物像・質問の観点・評価基準と重み・想定時間・必要なプロフィール)。 */
export function SkillPreview({ skill, actions }: SkillPreviewProps) {
  const { definition } = skill;
  return (
    <section
      aria-labelledby="skill-preview-title"
      className="flex min-w-0 flex-col gap-4.5 rounded-2xl border border-main-200 bg-sheet-bg p-6"
    >
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2 text-[0.8125rem] text-main-body-lighter">
          プレビュー
          <Badge tone="violet">{definition.type}</Badge>
        </div>
        <h2 id="skill-preview-title" className="text-[1.375rem] font-bold">
          {skill.name}
        </h2>
        <p className="text-sm text-main-body-lighter">{definition.persona}</p>
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-bold">質問の観点</h3>
        <TopicList topics={definition.topics} />
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-bold">評価基準と重み</h3>
        <CriteriaWeightList criteria={definition.criteria} />
      </div>
      <DescriptionList
        items={[
          { term: "想定時間", detail: `約 ${skill.minutes} 分(導入・本編・逆質問・クロージング)` },
          { term: "必要なプロフィール", detail: formatRequirements(definition.requirements) },
        ]}
      />
      <div className="flex flex-wrap gap-2.5 border-t border-main-100 pt-4.5">{actions}</div>
    </section>
  );
}

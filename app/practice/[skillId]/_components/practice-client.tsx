"use client";

import { ButtonLink } from "@/components/ui/button-link";
import { EmptyState } from "@/components/common/empty-state";
import { ResourceView } from "@/components/common/resource-view";
import { PracticeSurface } from "@/components/features/practice/practice-surface";
import { useSkills } from "@/hooks/use-skills";
import { PracticeSession } from "./practice-session";

/** S-5 練習(セッション): スキルを取得してから、準備〜面接中の画面を出す。 */
export function PracticeClient({ skillId }: { skillId: string }) {
  const skills = useSkills();
  return (
    <PracticeSurface>
      <ResourceView resource={skills}>
        {(list) => {
          const skill = list.find((s) => s.id === skillId);
          return skill ? (
            <PracticeSession skill={skill} />
          ) : (
            <EmptyState
              title="面接官スキルが見つかりません"
              description="削除されたか、URL が違う可能性があります。"
              action={<ButtonLink href="/skills">面接官スキルに戻る</ButtonLink>}
            />
          );
        }}
      </ResourceView>
    </PracticeSurface>
  );
}

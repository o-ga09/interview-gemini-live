"use client";

import { useState } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { Pane, Split } from "@/components/common/split";
import { SubHeading } from "@/components/common/text";
import { SkillCard } from "@/components/features/skill/skill-card";
import { SkillPreview } from "@/components/features/skill/skill-preview";
import { ButtonLink } from "@/components/ui/button-link";
import type { SkillView } from "@/lib/skill-definition";

/** 左にスキルの一覧、右に選択中のスキルのプレビューを出す。 */
export function SkillsBrowser({ skills }: { skills: ReadonlyArray<SkillView> }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const standard = skills.filter((s) => s.kind === "standard");
  const custom = skills.filter((s) => s.kind === "custom");
  const selected = skills.find((s) => s.id === selectedId) ?? skills[0];

  if (!selected) {
    return (
      <EmptyState
        title="面接官スキルがありません"
        description="「スキルを新規作成」から、自分用の面接官を作れます。"
      />
    );
  }

  const card = (s: SkillView) => (
    <SkillCard
      key={s.id}
      type={s.definition.type}
      name={s.name}
      description={s.definition.description}
      minutes={s.minutes}
      selected={s.id === selected.id}
      onClick={() => setSelectedId(s.id)}
    />
  );

  return (
    <Split>
      <Pane size="sm">
        <SubHeading>標準スキル(編集不可・複製できます)</SubHeading>
        {standard.map(card)}
        <SubHeading>自作スキル</SubHeading>
        {custom.length > 0 ? (
          custom.map(card)
        ) : (
          <EmptyState
            title="自作スキルはまだありません"
            description="標準スキルを複製して、自分向けに作れます。"
          />
        )}
      </Pane>
      <Pane size="md">
        <SkillPreview
          skill={selected}
          actions={
            <>
              <ButtonLink href={`/practice/${selected.id}`} size="lg">
                この面接官で練習を始める
              </ButtonLink>
              <ButtonLink
                href={
                  selected.kind === "standard"
                    ? `/skills/new?from=${selected.id}`
                    : `/skills/${selected.id}/edit`
                }
                variant="secondary"
                size="lg"
              >
                {selected.kind === "standard" ? "複製して編集" : "編集する"}
              </ButtonLink>
            </>
          }
        />
      </Pane>
    </Split>
  );
}

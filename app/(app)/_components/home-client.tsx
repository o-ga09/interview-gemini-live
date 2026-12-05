"use client";

import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { ResourceView } from "@/components/common/resource-view";
import { Section } from "@/components/common/section";
import { Grid, Stack } from "@/components/common/stack";
import { TextLink } from "@/components/common/text-link";
import { SessionList, SessionListItem } from "@/components/features/session/session-list-item";
import { SkillStartCard } from "@/components/features/skill/skill-start-card";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button-link";
import { useProfile } from "@/hooks/use-profile";
import { useSessionSummaries } from "@/hooks/use-session-summaries";
import { useSkills } from "@/hooks/use-skills";

const START_CARD_COUNT = 3;
const RECENT_COUNT = 3;

/** S-1 ホーム: 新規練習の開始・最近のセッション・プロフィール未入力時の誘導。 */
export function HomeClient() {
  const router = useRouter();
  const profile = useProfile();
  const skills = useSkills();
  const sessions = useSessionSummaries();

  return (
    <Stack gap="xl">
      <PageHeader
        title="今日の練習を始めましょう"
        description="面接官のタイプを選んで、声で話しかけるだけ。終了後に評価とフィードバックが届きます。"
      />

      {profile.data === null ? (
        <Alert
          tone="warning"
          title="プロフィールがまだ入力されていません"
          action={
            <ButtonLink href="/profile" variant="secondary">
              プロフィールを入力する
            </ButtonLink>
          }
        >
          志望先と職歴を入れると、面接官があなたに合わせた質問をします。
        </Alert>
      ) : null}

      <Section title="面接官を選んで開始">
        <ResourceView resource={skills}>
          {(list) => (
            <Grid>
              {list.slice(0, START_CARD_COUNT).map((s) => (
                <SkillStartCard
                  key={s.id}
                  type={s.definition.type}
                  name={s.name}
                  description={s.definition.description}
                  minutes={s.minutes}
                  onClick={() => router.push(`/practice/${s.id}`)}
                />
              ))}
            </Grid>
          )}
        </ResourceView>
      </Section>

      <Section
        title="最近のセッション"
        actions={<TextLink href="/history">履歴をすべて見る</TextLink>}
      >
        <ResourceView resource={sessions}>
          {(rows) =>
            rows.length === 0 ? (
              <EmptyState
                title="まだセッションがありません"
                description="面接官を選んで練習すると、ここに履歴が並びます。"
              />
            ) : (
              <SessionList>
                {rows.slice(0, RECENT_COUNT).map((r) => (
                  <SessionListItem
                    key={r.id}
                    skillName={r.skillName}
                    date={r.date}
                    duration={r.duration}
                    score={r.score}
                    action={
                      <ButtonLink href={`/history/${r.id}`} variant="secondary">
                        振り返りを見る
                      </ButtonLink>
                    }
                  />
                ))}
              </SessionList>
            )
          }
        </ResourceView>
      </Section>
    </Stack>
  );
}

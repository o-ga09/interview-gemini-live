"use client";

import { useRouter } from "next/navigation";
import { FormField } from "@/components/common/form-field";
import { NumberField } from "@/components/common/number-field";
import { PageHeader } from "@/components/common/page-header";
import { SectionCard } from "@/components/common/section-card";
import { Pane, Split } from "@/components/common/split";
import { Cluster, Grid, Stack } from "@/components/common/stack";
import { Text } from "@/components/common/text";
import { TextLink } from "@/components/common/text-link";
import { CriteriaWeightEditor } from "@/components/features/skill/criteria-weight-editor";
import { TopicEditor } from "@/components/features/skill/topic-editor";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { type SkillEditorMode, useSkillEditor } from "@/hooks/use-skill-editor";
import type { Skill } from "@/lib/api/types";
import {
  INTERVIEWER_TYPES,
  TONES,
  VOICES,
  type InterviewerType,
  type Tone,
  type VoiceId,
} from "@/lib/skill-definition";

export type SkillEditorProps = {
  skill: Skill | null;
  mode: SkillEditorMode;
};

/** スキルの編集フォーム(基本・ペルソナ・質問の観点・進行・評価基準・追加指示)。 */
export function SkillEditor({ skill, mode }: SkillEditorProps) {
  const router = useRouter();
  const editor = useSkillEditor(skill, mode, () => router.push("/skills"));
  const { form } = editor;

  return (
    <Stack gap="xl">
      <PageHeader
        back={<TextLink href="/skills">← 面接官スキルに戻る</TextLink>}
        title={mode === "create" ? "スキルを作成" : "スキルを編集"}
        description="標準スキルを複製して、自分向けにカスタマイズできます。"
      />

      {editor.problem ? (
        <Alert tone="danger" title="保存できません。">
          {editor.problem}
        </Alert>
      ) : null}
      {editor.apiError ? (
        <Alert tone="danger" title="保存できませんでした。">
          {editor.apiError}
        </Alert>
      ) : null}

      <Split>
        <Pane size="md">
          <SectionCard title="基本とペルソナ">
            <FormField label="スキル名">
              <Input value={form.name} onChange={(e) => editor.patch({ name: e.target.value })} />
            </FormField>
            <Grid min="sm">
              <FormField label="面接官タイプ">
                <Select
                  value={form.type}
                  onChange={(e) => editor.patch({ type: e.target.value as InterviewerType })}
                >
                  {INTERVIEWER_TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </Select>
              </FormField>
              <FormField label="口調">
                <Select
                  value={form.tone}
                  onChange={(e) => editor.patch({ tone: e.target.value as Tone })}
                >
                  {TONES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </Select>
              </FormField>
              <FormField label="声">
                <Select
                  value={form.voice}
                  onChange={(e) => editor.patch({ voice: e.target.value as VoiceId })}
                >
                  {VOICES.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </Select>
              </FormField>
            </Grid>
          </SectionCard>

          <SectionCard title="質問の観点と進行">
            <TopicEditor topics={form.topics} onChange={(topics) => editor.patch({ topics })} />
            <Grid min="xs" gap="sm">
              <NumberField
                label="導入(分)"
                value={form.phases.intro}
                onChange={(v) => editor.setPhase("intro", v)}
              />
              <NumberField
                label="本編(分)"
                value={form.phases.main}
                onChange={(v) => editor.setPhase("main", v)}
              />
              <NumberField
                label="逆質問(分)"
                value={form.phases.questions}
                onChange={(v) => editor.setPhase("questions", v)}
              />
              <NumberField
                label="締め(分)"
                value={form.phases.closing}
                onChange={(v) => editor.setPhase("closing", v)}
              />
            </Grid>
          </SectionCard>
        </Pane>

        <Pane size="sm">
          <SectionCard title="評価基準" tone={editor.problem ? "danger" : "default"}>
            <CriteriaWeightEditor criteria={form.criteria} onChange={editor.setWeight} />
          </SectionCard>

          <SectionCard title="制約・追加指示">
            <FormField label="面接官への追加指示">
              <Textarea
                rows={3}
                value={form.extraInstruction}
                onChange={(e) => editor.patch({ extraInstruction: e.target.value })}
              />
            </FormField>
            <Text size="sm" tone="muted">
              差別につながる質問をしないなどの安全上のルールは常に適用され、ここでは変更できません。
            </Text>
          </SectionCard>

          <Cluster gap="sm" justify="end">
            <ButtonLink href="/skills" variant="secondary" size="lg">
              キャンセル
            </ButtonLink>
            <Button size="lg" disabled={editor.pending} onClick={editor.save}>
              {editor.pending ? "保存しています…" : "スキルを保存"}
            </Button>
          </Cluster>
        </Pane>
      </Split>
    </Stack>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { PageHeader } from "@/components/common/page-header";
import { SectionCard } from "@/components/common/section-card";
import { Pane, Split } from "@/components/common/split";
import { Stack } from "@/components/common/stack";
import { Text } from "@/components/common/text";
import { TextLink } from "@/components/common/text-link";
import { CriterionResult } from "@/components/features/review/criterion-result";
import { RecordingPlayer } from "@/components/features/review/recording-player";
import { ScoreSummary } from "@/components/features/review/score-summary";
import { TranscriptBubble } from "@/components/features/review/transcript-bubble";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { useDeleteSession } from "@/hooks/use-delete-session";
import { useGenerateEvaluation } from "@/hooks/use-generate-evaluation";
import { useDeleteRecording, useRecording } from "@/hooks/use-recording";
import type { SessionDetailView } from "@/hooks/use-session-detail";
import { formatDateJst } from "@/lib/format";
import {
  averageScore,
  criterionViews,
  reviewSubtitle,
  toTranscriptMessages,
} from "@/lib/session-view";

export type ReviewViewProps = {
  data: SessionDetailView;
};

/** 振り返り画面の本体(総合評価・基準ごとの結果・文字起こし)。評価が無いときは生成を促す。 */
export function ReviewView({ data }: ReviewViewProps) {
  const { detail, skillName } = data;
  const router = useRouter();
  const deletion = useDeleteSession(() => router.push("/history"));
  const generation = useGenerateEvaluation(detail.id);
  const recording = useRecording(detail.id);
  const recordingDeletion = useDeleteRecording(detail.id);

  const evaluation = detail.evaluation;
  const total = averageScore(evaluation);
  const messages = toTranscriptMessages(detail.transcript);

  return (
    <Stack gap="xl">
      <PageHeader
        back={<TextLink href="/history">← 履歴に戻る</TextLink>}
        title="面接の振り返り"
        description={reviewSubtitle(skillName, detail)}
        actions={
          <>
            <Button variant="danger-outline" onClick={() => deletion.ask(detail.id)}>
              このセッションを削除
            </Button>
            <ButtonLink href="/skills">もう一度練習する</ButtonLink>
          </>
        }
      />

      {deletion.error ? (
        <Alert tone="danger" title="削除できませんでした。">
          {deletion.error}
        </Alert>
      ) : null}

      {recording.data ? (
        <RecordingPlayer
          url={recording.data.url}
          expiresOn={formatDateJst(recording.data.expiresAt)}
          pending={recordingDeletion.pending}
          onDelete={recordingDeletion.ask}
        />
      ) : null}
      {recordingDeletion.error ? (
        <Alert tone="danger" title="録音を削除できませんでした。">
          {recordingDeletion.error}
        </Alert>
      ) : null}

      <Split>
        <Pane size="md" grow>
          {evaluation && total !== null ? (
            <>
              <ScoreSummary score={total}>{evaluation.summary}</ScoreSummary>
              <SectionCard title="評価基準ごとの結果">
                {criterionViews(evaluation).map((c) => (
                  <CriterionResult
                    key={c.name}
                    name={c.name}
                    score={c.score}
                    verdict={c.verdict}
                    verdictLabel={c.verdictLabel}
                    note={c.note}
                  />
                ))}
              </SectionCard>
            </>
          ) : (
            <Alert
              tone="info"
              title="評価はまだありません"
              action={
                messages.length > 0 ? (
                  <Button disabled={generation.pending} onClick={generation.generate}>
                    {generation.pending ? "生成しています…" : "評価を生成する"}
                  </Button>
                ) : undefined
              }
            >
              {messages.length > 0
                ? "文字起こしをもとに、評価基準ごとの評価を作れます。"
                : "文字起こしが保存されていないため、評価を作れません。"}
              {generation.error ? (
                <Text tone="danger" size="sm" bold>
                  {generation.error}
                </Text>
              ) : null}
            </Alert>
          )}
        </Pane>

        <Pane size="sm">
          <SectionCard title="文字起こし">
            {messages.length > 0 ? (
              messages.map((m) => <TranscriptBubble key={m.id} speaker={m.speaker} text={m.text} />)
            ) : (
              <Text tone="muted" size="sm">
                文字起こしは保存されていません。
              </Text>
            )}
          </SectionCard>
        </Pane>
      </Split>

      <ConfirmDialog
        open={deletion.open}
        title="このセッションを削除しますか?"
        description="文字起こしと評価、保存した録音が消えます。元に戻せません。"
        onConfirm={deletion.confirm}
        onCancel={deletion.cancel}
      />
      <ConfirmDialog
        open={recordingDeletion.open}
        title="録音を削除しますか?"
        description="保存した音声だけが消えます(文字起こしと評価は残ります)。元に戻せません。"
        onConfirm={recordingDeletion.confirm}
        onCancel={recordingDeletion.cancel}
      />
    </Stack>
  );
}

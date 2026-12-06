"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { InterviewerStage } from "@/components/features/practice/interviewer-stage";
import { MicCheckRow } from "@/components/features/practice/mic-check-row";
import { PracticeBody } from "@/components/features/practice/practice-body";
import { PracticeControls } from "@/components/features/practice/practice-controls";
import { PracticeHeader } from "@/components/features/practice/practice-header";
import { PracticeSetupCard } from "@/components/features/practice/practice-setup-card";
import { ProfileShareFieldset } from "@/components/features/practice/profile-share-fieldset";
import { SelfViewTile } from "@/components/features/practice/self-view-tile";
import { TranscriptPanel } from "@/components/features/practice/transcript-panel";
import { Cluster } from "@/components/common/stack";
import { Text } from "@/components/common/text";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { useMicCheck } from "@/hooks/use-mic-check";
import { useSettings } from "@/hooks/use-settings";
import { usePracticeSession } from "@/hooks/use-practice-session";
import { DEFAULT_SHARE, SHARE_OPTIONS, type ShareId, interviewerStatus } from "@/lib/practice";
import { canEnd, inInterview } from "@/lib/practice-phase";
import { evaluationFailureNotice, transcriptNotice } from "@/lib/session-finish";
import type { SkillView } from "@/lib/skill-definition";

/** 準備中・接続中のカードと、面接中の画面を切り替える。 */
export function PracticeSession({ skill }: { skill: SkillView }) {
  const router = useRouter();
  const [share, setShare] = useState<Record<ShareId, boolean>>(DEFAULT_SHARE);
  const [settings] = useSettings();

  const session = usePracticeSession({
    skillId: skill.id,
    totalSeconds: skill.minutes * 60,
    questionTotal: skill.definition.questionCount,
    share,
    saveTranscript: settings.saveTranscript,
    recordAudio: settings.recordAudio,
    onFinished: (id) => router.push(`/history/${id}`),
  });
  const mic = useMicCheck(session.phase === "ready");

  if (!inInterview(session.phase)) {
    return (
      <PracticeSetupCard
        skillType={skill.definition.type}
        skillName={skill.name}
        minutes={skill.minutes}
        phase={session.phase}
        notice={
          mic.status === "denied" ? (
            <Alert
              tone="danger"
              title="マイクを使えません。"
              action={
                <Button variant="danger-outline" onClick={mic.retry}>
                  再試行
                </Button>
              }
            >
              ブラウザのアドレスバーでマイクを許可してから、もう一度お試しください。
            </Alert>
          ) : session.error ? (
            <Alert tone="danger" title="面接を開始できませんでした。">
              {session.error}
            </Alert>
          ) : undefined
        }
        actions={
          <>
            <ButtonLink href="/skills" variant="secondary" size="lg">
              戻る
            </ButtonLink>
            <Button
              size="lg"
              disabled={session.phase !== "ready" || mic.status !== "ok"}
              onClick={session.begin}
            >
              {session.phase === "connecting" ? "接続しています…" : "面接を開始する"}
            </Button>
          </>
        }
      >
        <MicCheckRow status={mic.status} level={mic.level} />
        <ProfileShareFieldset
          options={SHARE_OPTIONS.map((o) => ({ id: o.id, label: o.label, checked: share[o.id] }))}
          onChange={(id, checked) => setShare((s) => ({ ...s, [id]: checked }))}
        />
        <Text size="sm" tone="muted">
          音声と選んだ内容は Google(Gemini)へ送信されます。
        </Text>
        <Text size="sm" tone="muted">
          {transcriptNotice(settings.saveTranscript)}
        </Text>
      </PracticeSetupCard>
    );
  }

  return (
    <>
      <PracticeHeader
        skillType={skill.definition.type}
        skillName={skill.name}
        phase={session.phase}
        question={session.question}
        remainingSeconds={session.remaining}
        progress={session.progress}
      />
      <PracticeBody>
        <InterviewerStage
          name={`面接官(${skill.definition.type})`}
          status={interviewerStatus(session.messages, session.paused)}
          caption={session.caption}
          selfView={<SelfViewTile micOn={session.micOn} />}
        />
        <TranscriptPanel messages={session.messages} />
      </PracticeBody>
      {session.issue ? (
        <Alert
          tone="danger"
          title="接続エラー"
          action={
            <Cluster gap="sm">
              {session.issue.canRetry ? (
                <Button variant="danger-outline" onClick={session.retry}>
                  再接続する
                </Button>
              ) : null}
              <Button variant="danger-outline" onClick={session.end}>
                ここまでの記録を保存して終了
              </Button>
            </Cluster>
          }
        >
          {session.issue.message}
        </Alert>
      ) : null}
      {session.evaluationIssue ? (
        <Alert
          tone="danger"
          title="評価を生成できませんでした。"
          action={
            <Cluster gap="sm">
              <Button variant="danger-outline" onClick={session.retryEvaluation}>
                もう一度評価を生成する
              </Button>
              <Button variant="danger-outline" onClick={session.skipEvaluation}>
                評価せずに振り返りへ
              </Button>
            </Cluster>
          }
        >
          <Text size="sm">{session.evaluationIssue.message}</Text>
          <Text size="sm" tone="muted">
            {evaluationFailureNotice(settings.saveTranscript)}
          </Text>
        </Alert>
      ) : null}
      {session.error ? (
        <Alert
          tone="danger"
          title="面接の記録を保存できませんでした。"
          action={
            <Button variant="danger-outline" onClick={session.end}>
              もう一度保存する
            </Button>
          }
        >
          {session.error}
        </Alert>
      ) : null}
      <PracticeControls
        micOn={session.micOn}
        paused={session.paused}
        disabled={!canEnd(session.phase)}
        onToggleMic={session.toggleMic}
        onInterrupt={session.interrupt}
        onPause={session.togglePause}
        onEnd={session.end}
      />
    </>
  );
}

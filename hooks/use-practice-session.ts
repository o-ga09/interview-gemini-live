"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api/client";
import type { TranscriptTurn } from "@/lib/api/types";
import {
  type LiveConnection,
  type LiveStatus,
  type LiveTranscriptEvent,
  connectLive,
} from "@/lib/live/live-client";
import {
  applyChunk,
  closeOpen,
  emptyTranscript,
  type TranscriptState,
} from "@/lib/live/transcript";
import {
  type ShareId,
  currentQuestion,
  latestInterviewerText,
  progressPercent,
  remainingSeconds,
  scopesFromShare,
  toTurns,
} from "@/lib/practice";
import { type PracticePhase, clockRunning, phaseOnStatus } from "@/lib/practice-phase";
import { generateEvaluation, saveEndedSession } from "@/lib/session-finish";
import { saveRecording } from "@/lib/recording";
import { queryKeys } from "./query-keys";

export type { PracticePhase };

export type PracticeSessionParams = {
  skillId: string;
  /** 想定時間(秒)。経過すると自動で終了する */
  totalSeconds: number;
  /** 質問数の目安 */
  questionTotal: number;
  share: Record<ShareId, boolean>;
  /** 文字起こしを保存する(設定。opt-in)。オフなら保存せず、評価だけメモリ上の文字起こしで作る */
  saveTranscript: boolean;
  /** 練習音声を録音して保存する(設定。F-12)。保存に失敗しても、練習の結果(文字起こし・評価)には影響しない */
  recordAudio: boolean;
  /** 保存まで終えたら、セッション ID を渡す(振り返りへ移動する) */
  onFinished: (sessionId: string) => void;
};

/** 面接中に接続が切れたときの表示。canRetry なら再試行で会話を続けられる。 */
export type ConnectionIssue = { message: string; canRetry: boolean };

const messageOf = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/**
 * 練習(面接)の進行。準備中 → 接続中 → 面接中(⇄ 再接続中)→ 終了処理中 → 完了 / エラー。
 * セッション作成・面接官との接続・タイマー・文字起こしの保存までを持ち、画面は結果を表示するだけにする。
 */
export function usePracticeSession({
  skillId,
  totalSeconds,
  questionTotal,
  share,
  saveTranscript,
  recordAudio,
  onFinished,
}: PracticeSessionParams) {
  const [phase, setPhase] = useState<PracticePhase>("ready");
  const [transcript, setTranscript] = useState<TranscriptState>(emptyTranscript);
  const [micOn, setMicOn] = useState(true);
  const [paused, setPaused] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [issue, setIssue] = useState<ConnectionIssue | null>(null);
  /** 評価の生成に失敗したときの表示。再試行か、評価せずに振り返りへ進むかを選ぶ */
  const [evaluationIssue, setEvaluationIssue] = useState<{ message: string } | null>(null);

  const connection = useRef<LiveConnection | null>(null);
  const sessionId = useRef<string | null>(null);
  const startedAt = useRef<Date | null>(null);
  const client = useQueryClient();
  const elapsedRef = useRef(0);
  const transcriptRef = useRef<TranscriptState>(emptyTranscript);
  /** 各吹き出しが始まった時点の経過秒(文字起こしの発話時刻に使う) */
  const startsAt = useRef<number[]>([]);
  const micRef = useRef(true);
  const pausedRef = useRef(false);
  const phaseRef = useRef<PracticePhase>("ready");
  const finishing = useRef(false);
  /** 文字起こしの保存まで済んだ(再試行で二重に保存しない) */
  const saved = useRef(false);
  /** 終了時点の文字起こし(評価の再試行で使う) */
  const finalTurns = useRef<TranscriptTurn[]>([]);
  /** 面接中に録音した音声(終了時に受け取り、文字起こしの保存後にアップロードする) */
  const recordingBlob = useRef<Blob | null>(null);
  const recordingUpload = useRef<Promise<void> | null>(null);
  const onFinishedRef = useRef(onFinished);
  useEffect(() => {
    onFinishedRef.current = onFinished;
  });

  const changePhase = useCallback((next: PracticePhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const onTranscript = useCallback((e: LiveTranscriptEvent) => {
    const prev = transcriptRef.current;
    let next: TranscriptState;
    if (e.kind === "turn-end") {
      next = closeOpen(prev);
    } else if (e.kind === "chunk") {
      next = applyChunk(prev, e.speaker, e.text);
    } else {
      next = closeOpen(applyChunk(closeOpen(prev), e.speaker, e.text));
    }
    if (next.messages.length > prev.messages.length) startsAt.current.push(elapsedRef.current);
    transcriptRef.current = next;
    setTranscript(next);
  }, []);

  const onStatus = useCallback(
    (status: LiveStatus) => {
      changePhase(phaseOnStatus(phaseRef.current, status));
      setIssue(
        status.phase === "error"
          ? { message: status.error.message, canRetry: status.error.retryable }
          : null,
      );
    },
    [changePhase],
  );

  const begin = useCallback(async () => {
    if (phase !== "ready") return;
    setError(null);
    changePhase("connecting");
    try {
      const created = await api.sessions.create({ skillId, profileScope: scopesFromShare(share) });
      sessionId.current = created.sessionId;
      connection.current = await connectLive({
        ticket: created.token,
        record: recordAudio,
        onTranscript,
        onStatus,
      });
      startedAt.current = new Date();
      changePhase("live");
    } catch (e) {
      // 作成済みのセッションを開いたままにしない
      const id = sessionId.current;
      sessionId.current = null;
      if (id) {
        void api.sessions
          .saveTranscript(id, { status: "aborted", endedAt: new Date().toISOString(), turns: [] })
          .catch(() => {});
      }
      setError(messageOf(e, "面接を開始できませんでした。"));
      changePhase("ready");
    }
  }, [phase, skillId, share, recordAudio, changePhase, onTranscript, onStatus]);

  /** 評価を生成する。失敗したら evaluationIssue を立てて false(生成済み 409 は成功扱い)。 */
  const evaluate = useCallback(
    async (id: string): Promise<boolean> => {
      setEvaluationIssue(null);
      const message = await generateEvaluation(
        api.sessions,
        id,
        finalTurns.current,
        saveTranscript,
      );
      if (message === null) return true;
      setEvaluationIssue({ message });
      return false;
    },
    [saveTranscript],
  );

  const finalize = useCallback(
    async (id: string) => {
      // 新しいセッションが履歴に載るよう、履歴まわりのキャッシュを古いものとして扱う
      await client.invalidateQueries({ queryKey: queryKeys.sessions.all });
      // 振り返り画面で録音をすぐ再生できるよう、アップロードを待ってから移動する
      await recordingUpload.current;
      await client.invalidateQueries({ queryKey: queryKeys.recording.all });
      await client.invalidateQueries({ queryKey: queryKeys.usage.all });
      changePhase("done");
      onFinishedRef.current(id);
    },
    [client, changePhase],
  );

  const end = useCallback(async () => {
    if (finishing.current) return;
    finishing.current = true;
    setError(null);
    setIssue(null);
    changePhase("ending");
    // 録音は接続を閉じる前に受け取る(閉じると音声の入出力が止まる)
    recordingBlob.current = (await connection.current?.stopRecording()) ?? recordingBlob.current;
    connection.current?.close();
    connection.current = null;

    const id = sessionId.current;
    if (!id) {
      // 開始前に終了が呼ばれた(通常は起きない)。準備に戻す
      finishing.current = false;
      changePhase("ready");
      return;
    }
    if (!saved.current) {
      const now = new Date();
      const messages = transcriptRef.current.messages.map((m, i) => ({
        ...m,
        atSeconds: startsAt.current[i] ?? 0,
      }));
      finalTurns.current = toTurns(messages, startedAt.current ?? now);
      try {
        await saveEndedSession(api.sessions, id, finalTurns.current, now, saveTranscript);
      } catch (e) {
        finishing.current = false;
        setError(messageOf(e, "文字起こしを保存できませんでした。"));
        return;
      }
      saved.current = true;
    }
    // 録音のアップロードは評価の生成と並行して行う。失敗しても練習の結果には影響しない(1 度だけ試す)
    const blob = recordingBlob.current;
    recordingBlob.current = null;
    if (blob) {
      recordingUpload.current = saveRecording(api.sessions.recording, id, blob)
        .then(() => {})
        .catch((e) => console.warn("recording upload failed", e instanceof Error ? e.message : e));
    }
    if (!(await evaluate(id))) return;
    await finalize(id);
  }, [changePhase, saveTranscript, evaluate, finalize]);

  // 面接中は 1 秒ごとに経過を進める(一時停止中・再接続中は止める)。想定時間に達したら自動で終了する
  const running = clockRunning(phase, paused);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      elapsedRef.current += 1;
      setElapsed(elapsedRef.current);
      if (elapsedRef.current >= totalSeconds) void end();
    }, 1000);
    return () => clearInterval(timer);
  }, [running, totalSeconds, end]);

  // 画面を離れるときは接続を閉じる
  useEffect(
    () => () => {
      connection.current?.close();
    },
    [],
  );

  const toggleMic = useCallback(() => {
    const next = !micRef.current;
    micRef.current = next;
    setMicOn(next);
    connection.current?.setMicEnabled(next);
  }, []);

  const togglePause = useCallback(() => {
    const next = !pausedRef.current;
    pausedRef.current = next;
    setPaused(next);
    connection.current?.setPaused(next);
  }, []);

  const interrupt = useCallback(() => connection.current?.interrupt(), []);

  const retry = useCallback(() => {
    setIssue(null);
    changePhase("reconnecting");
    connection.current?.retry();
  }, [changePhase]);

  const retryEvaluation = useCallback(async () => {
    const id = sessionId.current;
    if (!id) return;
    if (await evaluate(id)) await finalize(id);
  }, [evaluate, finalize]);

  /** 評価せずに振り返りへ進む。保存していれば、振り返り画面からあとで生成できる。 */
  const skipEvaluation = useCallback(async () => {
    const id = sessionId.current;
    if (!id) return;
    setEvaluationIssue(null);
    await finalize(id);
  }, [finalize]);

  const messages = transcript.messages;
  return {
    phase,
    error,
    /** 面接中に接続が切れた(再接続に失敗した)ときの表示 */
    issue,
    evaluationIssue,
    micOn,
    paused,
    messages,
    caption: latestInterviewerText(messages),
    question: { current: currentQuestion(messages, questionTotal), total: questionTotal },
    remaining: remainingSeconds(totalSeconds, elapsed),
    progress: progressPercent(totalSeconds, elapsed),
    begin,
    end,
    retry,
    retryEvaluation,
    skipEvaluation,
    toggleMic,
    togglePause,
    interrupt,
  };
}

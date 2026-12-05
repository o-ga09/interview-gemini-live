"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api/client";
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
import { queryKeys } from "./query-keys";

export type { PracticePhase };

export type PracticeSessionParams = {
  skillId: string;
  /** 想定時間(秒)。経過すると自動で終了する */
  totalSeconds: number;
  /** 質問数の目安 */
  questionTotal: number;
  share: Record<ShareId, boolean>;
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
  onFinished,
}: PracticeSessionParams) {
  const [phase, setPhase] = useState<PracticePhase>("ready");
  const [transcript, setTranscript] = useState<TranscriptState>(emptyTranscript);
  const [micOn, setMicOn] = useState(true);
  const [paused, setPaused] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [issue, setIssue] = useState<ConnectionIssue | null>(null);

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
        token: created.token,
        model: created.model,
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
  }, [phase, skillId, share, changePhase, onTranscript, onStatus]);

  const end = useCallback(async () => {
    if (finishing.current) return;
    finishing.current = true;
    setError(null);
    setIssue(null);
    changePhase("ending");
    connection.current?.close();
    connection.current = null;

    const id = sessionId.current;
    if (!id) {
      // 開始前に終了が呼ばれた(通常は起きない)。準備に戻す
      finishing.current = false;
      changePhase("ready");
      return;
    }
    const now = new Date();
    const messages = transcriptRef.current.messages.map((m, i) => ({
      ...m,
      atSeconds: startsAt.current[i] ?? 0,
    }));
    try {
      await api.sessions.saveTranscript(id, {
        status: "completed",
        endedAt: now.toISOString(),
        turns: toTurns(messages, startedAt.current ?? now),
      });
    } catch (e) {
      finishing.current = false;
      setError(messageOf(e, "文字起こしを保存できませんでした。"));
      return;
    }
    // 評価の生成に失敗しても面接の記録は残っている。振り返り画面から生成し直せる
    if (messages.length > 0) {
      await api.sessions.createEvaluation(id).catch((e: unknown) => {
        if (!(e instanceof ApiError)) throw e;
      });
    }
    // 新しいセッションが履歴に載るよう、履歴まわりのキャッシュを古いものとして扱う
    await client.invalidateQueries({ queryKey: queryKeys.sessions.all });
    changePhase("done");
    onFinishedRef.current(id);
  }, [client, changePhase]);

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

  const messages = transcript.messages;
  return {
    phase,
    error,
    /** 面接中に接続が切れた(再接続に失敗した)ときの表示 */
    issue,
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
    toggleMic,
    togglePause,
    interrupt,
  };
}

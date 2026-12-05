"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api/client";
import { type LiveConnection, connectLive } from "@/lib/live/live-client";
import {
  type ShareId,
  currentQuestion,
  latestInterviewerText,
  progressPercent,
  remainingSeconds,
  scopesFromShare,
  toTurns,
} from "@/lib/practice";
import type { TranscriptMessage } from "@/lib/session-view";
import { queryKeys } from "./query-keys";

export type PracticePhase = "ready" | "connecting" | "live" | "ending";

type TimedMessage = TranscriptMessage & { atSeconds: number };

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

const messageOf = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/**
 * 練習(面接)の進行。準備中 → 接続中 → 面接中 → 終了処理中。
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
  const [messages, setMessages] = useState<TimedMessage[]>([]);
  const [micOn, setMicOn] = useState(true);
  const [paused, setPaused] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const connection = useRef<LiveConnection | null>(null);
  const sessionId = useRef<string | null>(null);
  const startedAt = useRef<Date | null>(null);
  const client = useQueryClient();
  const elapsedRef = useRef(0);
  const messagesRef = useRef<TimedMessage[]>([]);
  const micRef = useRef(true);
  const pausedRef = useRef(false);
  const finishing = useRef(false);
  const onFinishedRef = useRef(onFinished);
  useEffect(() => {
    onFinishedRef.current = onFinished;
  });

  const begin = useCallback(async () => {
    if (phase !== "ready") return;
    setError(null);
    setPhase("connecting");
    try {
      const created = await api.sessions.create({ skillId, profileScope: scopesFromShare(share) });
      sessionId.current = created.sessionId;
      connection.current = await connectLive({
        token: created.token,
        model: created.model,
        onMessage: (m) => {
          const next = [
            ...messagesRef.current,
            { id: String(messagesRef.current.length), ...m, atSeconds: elapsedRef.current },
          ];
          messagesRef.current = next;
          setMessages(next);
        },
      });
      startedAt.current = new Date();
      setPhase("live");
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
      setPhase("ready");
    }
  }, [phase, skillId, share]);

  const end = useCallback(async () => {
    if (finishing.current) return;
    finishing.current = true;
    setError(null);
    setPhase("ending");
    connection.current?.close();
    connection.current = null;

    const id = sessionId.current;
    if (!id) {
      // 開始前に終了が呼ばれた(通常は起きない)。準備に戻す
      finishing.current = false;
      setPhase("ready");
      return;
    }
    const now = new Date();
    try {
      await api.sessions.saveTranscript(id, {
        status: "completed",
        endedAt: now.toISOString(),
        turns: toTurns(messagesRef.current, startedAt.current ?? now),
      });
    } catch (e) {
      finishing.current = false;
      setError(messageOf(e, "文字起こしを保存できませんでした。"));
      return;
    }
    // 評価の生成に失敗しても面接の記録は残っている。振り返り画面から生成し直せる
    if (messagesRef.current.length > 0) {
      await api.sessions.createEvaluation(id).catch((e: unknown) => {
        if (!(e instanceof ApiError)) throw e;
      });
    }
    // 新しいセッションが履歴に載るよう、履歴まわりのキャッシュを古いものとして扱う
    await client.invalidateQueries({ queryKey: queryKeys.sessions.all });
    onFinishedRef.current(id);
  }, [client]);

  // 面接中は 1 秒ごとに経過を進める(一時停止中は止める)。想定時間に達したら自動で終了する
  useEffect(() => {
    if (phase !== "live" || paused) return;
    const timer = setInterval(() => {
      elapsedRef.current += 1;
      setElapsed(elapsedRef.current);
      if (elapsedRef.current >= totalSeconds) void end();
    }, 1000);
    return () => clearInterval(timer);
  }, [phase, paused, totalSeconds, end]);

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

  return {
    phase,
    error,
    micOn,
    paused,
    messages: messages.map(({ id, speaker, text }) => ({ id, speaker, text })),
    caption: latestInterviewerText(messages),
    question: { current: currentQuestion(messages, questionTotal), total: questionTotal },
    remaining: remainingSeconds(totalSeconds, elapsed),
    progress: progressPercent(totalSeconds, elapsed),
    begin,
    end,
    toggleMic,
    togglePause,
    interrupt,
  };
}

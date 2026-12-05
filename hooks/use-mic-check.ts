"use client";

import { useCallback, useEffect, useState } from "react";
import { rmsLevel } from "@/lib/practice";

export type MicStatus = "checking" | "ok" | "denied";

/**
 * 練習前のマイク確認。許可を求め、入力レベルを 0〜1 で返す。
 * enabled が false になる(面接を始める)か画面を離れると、マイクを解放する。
 */
export function useMicCheck(enabled: boolean) {
  const [status, setStatus] = useState<MicStatus>("checking");
  const [level, setLevel] = useState(0);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let context: AudioContext | null = null;
    let raf = 0;

    const request = navigator.mediaDevices
      ? navigator.mediaDevices.getUserMedia({ audio: true })
      : Promise.reject(new Error("マイクを使えない環境です"));

    request
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        setStatus("ok");
        context = new AudioContext();
        const analyser = context.createAnalyser();
        analyser.fftSize = 512;
        context.createMediaStreamSource(s).connect(analyser);
        const buf = new Uint8Array(analyser.fftSize);
        const tick = () => {
          analyser.getByteTimeDomainData(buf);
          setLevel(rmsLevel(buf));
          raf = requestAnimationFrame(tick);
        };
        tick();
      })
      .catch(() => {
        if (!cancelled) setStatus("denied");
      });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      void context?.close();
    };
  }, [enabled, attempt]);

  const retry = useCallback(() => {
    setStatus("checking");
    setAttempt((n) => n + 1);
  }, []);

  return { status, level, retry };
}

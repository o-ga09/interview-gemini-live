"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type Resource<T> = {
  /** 読み込み前は undefined */
  data: T | undefined;
  error: Error | null;
  isLoading: boolean;
  /** 再取得する(画面は読み込み済みの内容を残したまま更新する) */
  reload: () => void;
  /** 取得結果を手元で差し替える(保存・削除の直後に、再取得を待たず反映する) */
  mutate: (data: T) => void;
};

type Result<T> = { key: string; tick: number; data: T | undefined; error: Error | null };

/**
 * 画面の読み取り用フック。key が変わると取り直す。
 * 画面から fetch / axios を直接呼ばず、必ずこのフック(または api クライアントを呼ぶフック)を通す。
 */
export function useResource<T>(key: string, fetcher: () => Promise<T>): Resource<T> {
  const fetcherRef = useRef(fetcher);
  useEffect(() => {
    fetcherRef.current = fetcher;
  });

  const [result, setResult] = useState<Result<T> | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetcherRef.current().then(
      (data) => {
        if (!cancelled) setResult({ key, tick, data, error: null });
      },
      (error: unknown) => {
        if (cancelled) return;
        const err = error instanceof Error ? error : new Error(String(error));
        // 再取得に失敗しても、読み込み済みの内容は残す
        setResult((prev) => ({
          key,
          tick,
          data: prev?.key === key ? prev.data : undefined,
          error: err,
        }));
      },
    );
    return () => {
      cancelled = true;
    };
    // key か tick が変わったときだけ取り直す(fetcher は ref 経由で最新を使う)
  }, [key, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const mutate = useCallback((data: T) => setResult({ key, tick, data, error: null }), [key, tick]);

  // 別の key の結果は使わない。今の key・tick の結果が来るまでは読み込み中
  const current = result?.key === key ? result : null;
  return {
    data: current?.data,
    error: current && current.tick === tick ? current.error : null,
    isLoading: !current || current.tick !== tick,
    reload,
    mutate,
  };
}

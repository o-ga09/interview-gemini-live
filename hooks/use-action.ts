"use client";

import { useCallback, useState } from "react";

/**
 * 保存・削除などの書き込み操作の実行状態(実行中・エラー)を持つ。
 * run は成功すると結果を、失敗すると undefined を返し、error にメッセージを残す。
 */
export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async <T>(fn: () => Promise<T>): Promise<{ value: T } | undefined> => {
    setPending(true);
    setError(null);
    try {
      return { value: await fn() };
    } catch (e) {
      setError(e instanceof Error ? e.message : "処理に失敗しました。");
      return undefined;
    } finally {
      setPending(false);
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return { pending, error, run, clearError };
}

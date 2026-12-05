"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { ApiError } from "@/lib/api/client";

/** 取得結果を新鮮とみなす時間。この間は画面を行き来しても取り直さない。 */
const STALE_TIME_MS = 30_000;
/** 一時的な失敗(通信・5xx)だけ、この回数まで自動で再試行する。 */
const MAX_RETRIES = 1;

function shouldRetry(failureCount: number, error: Error): boolean {
  // 4xx は再試行しても結果が変わらない
  if (error instanceof ApiError && error.status < 500) return false;
  return failureCount < MAX_RETRIES;
}

/** API の状態(取得結果のキャッシュ・再取得・書き込み後の更新)を TanStack Query で管理する。 */
export function QueryProvider({ children }: { children: ReactNode }) {
  // クライアントはレンダーをまたいで同じものを使う(state で 1 度だけ作る)
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: STALE_TIME_MS, retry: shouldRetry } },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

"use client";

import { useEffect } from "react";
import { worker } from "@/mocks/browser";

// 開発時の StrictMode は effect を 2 回走らせる。ワーカーの起動は 1 回だけにする
let starting: Promise<unknown> | null = null;
const startWorker = () => (starting ??= worker.start({ onUnhandledFrame: "bypass" }));

/** MSW のワーカーを起動し、起動できたら onReady を呼ぶ(ブラウザ専用。ApiMockingProvider から読み込む)。 */
export default function MockWorker({ onReady }: { onReady: () => void }) {
  useEffect(() => {
    let cancelled = false;
    startWorker().then(() => {
      if (!cancelled) onReady();
    });
    return () => {
      cancelled = true;
    };
  }, [onReady]);

  return null;
}

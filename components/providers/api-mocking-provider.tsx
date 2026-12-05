"use client";

import dynamic from "next/dynamic";
import { type ReactNode, useCallback, useState } from "react";

const enabled = process.env.NEXT_PUBLIC_API_MOCKING === "enabled";

// 無効なときは import ごと消える(本番のバンドルにモックを含めない)。msw/browser は SSR では読めないため ssr: false
const MockWorker = enabled ? dynamic(() => import("./mock-worker"), { ssr: false }) : null;

/**
 * NEXT_PUBLIC_API_MOCKING=enabled のとき、/api を MSW のモックで受ける(API 未実装の間の画面開発用)。
 * ワーカーが起動するまで子を描画しない(起動前のリクエストが本物の API に飛ぶのを避ける)。
 * 事前に `pnpm exec msw init public` で public/mockServiceWorker.js を生成しておく(docs/api/README.md)。
 */
export function ApiMockingProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(!enabled);
  const onReady = useCallback(() => setReady(true), []);

  return (
    <>
      {MockWorker ? <MockWorker onReady={onReady} /> : null}
      {ready ? children : null}
    </>
  );
}

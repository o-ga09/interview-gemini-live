"use client";

import { api } from "@/lib/api/client";
import { useAction } from "./use-action";

/** 評価がまだ無いセッションの評価を生成する。 */
export function useGenerateEvaluation(sessionId: string, onGenerated: () => void) {
  const action = useAction();
  return {
    pending: action.pending,
    error: action.error,
    async generate() {
      const res = await action.run(() => api.sessions.createEvaluation(sessionId));
      if (res) onGenerated();
    },
  };
}

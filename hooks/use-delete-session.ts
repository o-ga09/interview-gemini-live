"use client";

import { useState } from "react";
import { api } from "@/lib/api/client";
import { useAction } from "./use-action";

/** セッション削除の確認から実行まで(履歴・振り返りで共通)。 */
export function useDeleteSession(onDeleted: (id: string) => void) {
  const [targetId, setTargetId] = useState<string | null>(null);
  const action = useAction();

  return {
    /** 確認ダイアログを開いているか */
    open: targetId !== null,
    error: action.error,
    pending: action.pending,
    ask: (id: string) => {
      action.clearError();
      setTargetId(id);
    },
    cancel: () => setTargetId(null),
    async confirm() {
      if (!targetId) return;
      const id = targetId;
      setTargetId(null);
      const res = await action.run(() => api.sessions.remove(id));
      if (res) onDeleted(id);
    },
  };
}

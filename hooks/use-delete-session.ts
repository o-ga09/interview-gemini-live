"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/api/client";
import { queryKeys } from "./query-keys";
import { errorMessage } from "./resource";

/**
 * セッション削除の確認から実行まで(履歴・振り返りで共通)。
 * 成功すると、そのセッションのキャッシュを捨て、履歴の一覧を取り直す。
 */
export function useDeleteSession(onDeleted?: (id: string) => void) {
  const client = useQueryClient();
  const [targetId, setTargetId] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (id: string) => api.sessions.remove(id),
    onSuccess: (_, id) => {
      // 削除済みの詳細を、表示中の画面が取り直して 404 にならないよう、先に捨てる
      client.removeQueries({ queryKey: queryKeys.sessions.detail(id) });
      void client.invalidateQueries({ queryKey: queryKeys.sessions.list() });
      void client.invalidateQueries({ queryKey: queryKeys.usage.all });
      onDeleted?.(id);
    },
  });

  return {
    /** 確認ダイアログを開いているか */
    open: targetId !== null,
    error: mutation.error ? errorMessage(mutation.error) : null,
    pending: mutation.isPending,
    ask: (id: string) => {
      mutation.reset();
      setTargetId(id);
    },
    cancel: () => setTargetId(null),
    confirm() {
      if (!targetId) return;
      const id = targetId;
      setTargetId(null);
      mutation.mutate(id);
    },
  };
}

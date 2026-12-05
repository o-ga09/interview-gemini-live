"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/api/client";
import { errorMessage } from "./resource";

/** 全データ削除の確認から実行まで(設定・プライバシー画面)。成功すると、API のキャッシュをすべて捨てる。 */
export function useDeleteAllData() {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const mutation = useMutation({
    mutationFn: () => api.data.removeAll(),
    onSuccess: () => client.resetQueries(),
  });

  return {
    open,
    done: mutation.isSuccess,
    error: mutation.error ? errorMessage(mutation.error) : null,
    pending: mutation.isPending,
    ask: () => {
      mutation.reset();
      setOpen(true);
    },
    cancel: () => setOpen(false),
    confirm() {
      setOpen(false);
      mutation.mutate();
    },
  };
}

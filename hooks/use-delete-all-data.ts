"use client";

import { useState } from "react";
import { api } from "@/lib/api/client";
import { useAction } from "./use-action";

/** 全データ削除の確認から実行まで(設定・プライバシー画面)。 */
export function useDeleteAllData() {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const action = useAction();

  return {
    open,
    done,
    error: action.error,
    pending: action.pending,
    ask: () => {
      action.clearError();
      setDone(false);
      setOpen(true);
    },
    cancel: () => setOpen(false),
    async confirm() {
      setOpen(false);
      const res = await action.run(() => api.data.removeAll());
      if (res) setDone(true);
    },
  };
}

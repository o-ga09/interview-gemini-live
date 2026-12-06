"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/api/client";
import type { Recording } from "@/lib/api/types";
import { queryKeys } from "./query-keys";
import { errorMessage, toResource } from "./resource";

/** セッションの録音(F-12)。無ければ data は null。再生用の URL は 1 時間で切れるため、古くなったら取り直す。 */
export function useRecording(sessionId: string) {
  return toResource(
    useQuery<Recording | null>({
      queryKey: queryKeys.recording.detail(sessionId),
      queryFn: () => api.sessions.recording.get(sessionId),
      staleTime: 30 * 60 * 1000,
    }),
  );
}

/** 録音の削除の確認から実行まで。成功すると、録音のキャッシュを空にする(再生欄が消える)。 */
export function useDeleteRecording(sessionId: string) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const mutation = useMutation({
    mutationFn: () => api.sessions.recording.remove(sessionId),
    onSuccess: () => client.setQueryData(queryKeys.recording.detail(sessionId), null),
  });
  return {
    open,
    pending: mutation.isPending,
    error: mutation.error ? errorMessage(mutation.error) : null,
    ask: () => {
      mutation.reset();
      setOpen(true);
    },
    cancel: () => setOpen(false),
    confirm: () => {
      setOpen(false);
      mutation.mutate();
    },
  };
}

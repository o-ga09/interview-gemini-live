"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { queryKeys } from "./query-keys";
import { errorMessage } from "./resource";

/** 評価がまだ無いセッションの評価を生成する。成功すると、振り返りと履歴の一覧を取り直す。 */
export function useGenerateEvaluation(sessionId: string) {
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => api.sessions.createEvaluation(sessionId),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.sessions.all }),
  });
  return {
    pending: mutation.isPending,
    error: mutation.error ? errorMessage(mutation.error) : null,
    generate: () => mutation.mutate(),
  };
}

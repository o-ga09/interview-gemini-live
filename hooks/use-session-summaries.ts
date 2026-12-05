"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { type SessionSummary, toSessionSummary } from "@/lib/session-view";
import { queryKeys } from "./query-keys";
import { toResource } from "./resource";
import { sessionDetailOptions } from "./use-session-detail";

/**
 * 履歴の一覧(スキル名・総合点つき)。
 * 一覧 API のセッションは点数を持たないため、各セッションの詳細から評価を引く。
 * 詳細は振り返り画面と同じキャッシュに入るので、開いたことのあるセッションは取り直さない。
 * (件数が増えて重くなったら、一覧 API に総合点を載せる)
 */
export function useSessionSummaries() {
  const client = useQueryClient();
  return toResource(
    useQuery<SessionSummary[]>({
      queryKey: queryKeys.sessions.list(),
      queryFn: async () => {
        const [list, skills] = await Promise.all([
          api.sessions.list(),
          client.fetchQuery({ queryKey: queryKeys.skills.list(), queryFn: api.skills.list }),
        ]);
        const names = new Map(skills.map((s) => [s.id, s.name]));
        const details = await Promise.all(
          list.items.map((s) => client.fetchQuery(sessionDetailOptions(s.id))),
        );
        return list.items.map((s, i) =>
          toSessionSummary(s, names.get(s.skillId) ?? "削除されたスキル", details[i].evaluation),
        );
      },
    }),
  );
}

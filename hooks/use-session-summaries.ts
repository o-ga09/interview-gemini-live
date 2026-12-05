"use client";

import { api } from "@/lib/api/client";
import { type SessionSummary, toSessionSummary } from "@/lib/session-view";
import { useResource } from "./use-resource";

/**
 * 履歴の一覧(スキル名・総合点つき)。
 * 一覧 API のセッションは点数を持たないため、各セッションの詳細から評価を引く。
 * (件数が増えて重くなったら、一覧 API に総合点を載せる)
 */
export function useSessionSummaries() {
  return useResource<SessionSummary[]>("session-summaries", async () => {
    const [list, skills] = await Promise.all([api.sessions.list(), api.skills.list()]);
    const names = new Map(skills.map((s) => [s.id, s.name]));
    const details = await Promise.all(list.items.map((s) => api.sessions.get(s.id)));
    return list.items.map((s, i) =>
      toSessionSummary(s, names.get(s.skillId) ?? "削除されたスキル", details[i].evaluation),
    );
  });
}

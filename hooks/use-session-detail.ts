"use client";

import { queryOptions, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { SessionDetail } from "@/lib/api/types";
import { queryKeys } from "./query-keys";
import { combineResources, toResource } from "./resource";
import { useSkillList } from "./use-skills";

export type SessionDetailView = { detail: SessionDetail; skillName: string };

const DELETED_SKILL_NAME = "削除されたスキル";

/** セッション 1 件の取得設定。履歴一覧の総合点の集計と振り返り画面で、同じキャッシュを使う。 */
export function sessionDetailOptions(id: string) {
  return queryOptions({
    queryKey: queryKeys.sessions.detail(id),
    queryFn: () => api.sessions.get(id),
  });
}

/** セッション 1 件(文字起こし・評価つき)とスキル名。スキル名はスキル一覧のキャッシュから引く。 */
export function useSessionDetail(id: string) {
  const detail = toResource(useQuery(sessionDetailOptions(id)));
  const names = useSkillList((skills) => new Map(skills.map((s) => [s.id, s.name])));
  return combineResources(detail, names, (d, n): SessionDetailView => ({
    detail: d,
    skillName: n.get(d.skillId) ?? DELETED_SKILL_NAME,
  }));
}

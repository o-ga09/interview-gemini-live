"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { type SkillView, toSkillView } from "@/lib/skill-definition";
import { queryKeys } from "./query-keys";
import { toResource } from "./resource";

/** スキル一覧を、標準 → 自作の順に並べて表示用にする。 */
function toSortedViews(skills: Parameters<typeof toSkillView>[0][]): SkillView[] {
  const views = skills.map(toSkillView);
  return [
    ...views.filter((s) => s.kind === "standard"),
    ...views.filter((s) => s.kind === "custom"),
  ];
}

/** スキルの生の一覧(キャッシュの元)。画面用の変換は select で行うため、他の取得とキャッシュを共有できる。 */
export function useSkillList<T>(
  select: (skills: Awaited<ReturnType<typeof api.skills.list>>) => T,
) {
  return toResource(
    useQuery({ queryKey: queryKeys.skills.list(), queryFn: api.skills.list, select }),
  );
}

/** スキル一覧(標準 → 自作の順)。 */
export function useSkills() {
  return useSkillList(toSortedViews);
}

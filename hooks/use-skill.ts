"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { Skill } from "@/lib/api/types";
import { queryKeys } from "./query-keys";
import { type Resource, toResource } from "./resource";

/** スキル 1 件(編集・複製の元)。id が null なら新規作成で、data は null。 */
export function useSkill(id: string | null): Resource<Skill | null> {
  const query = useQuery({
    queryKey: queryKeys.skills.detail(id ?? ""),
    queryFn: () => api.skills.get(id as string),
    enabled: id !== null,
  });
  if (id === null) return { data: null, error: null, reload: () => {} };
  return toResource(query);
}

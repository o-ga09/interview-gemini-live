"use client";

import { api } from "@/lib/api/client";
import type { Skill } from "@/lib/api/types";
import { useResource } from "./use-resource";

/** スキル 1 件(編集・複製の元)。id が null なら新規作成で、data は null。 */
export function useSkill(id: string | null) {
  return useResource<Skill | null>(`skill:${id}`, async () => (id ? api.skills.get(id) : null));
}

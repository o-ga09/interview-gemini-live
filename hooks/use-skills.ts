"use client";

import { api } from "@/lib/api/client";
import { type SkillView, toSkillView } from "@/lib/skill-definition";
import { useResource } from "./use-resource";

/** スキル一覧(標準 → 自作の順)。 */
export function useSkills() {
  return useResource<SkillView[]>("skills", async () => {
    const skills = await api.skills.list();
    const views = skills.map(toSkillView);
    return [
      ...views.filter((s) => s.kind === "standard"),
      ...views.filter((s) => s.kind === "custom"),
    ];
  });
}

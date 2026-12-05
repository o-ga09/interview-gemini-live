"use client";

import { api } from "@/lib/api/client";
import type { SessionDetail } from "@/lib/api/types";
import { useResource } from "./use-resource";

export type SessionDetailView = { detail: SessionDetail; skillName: string };

/** セッション 1 件(文字起こし・評価つき)とスキル名。 */
export function useSessionDetail(id: string) {
  return useResource<SessionDetailView>(`session:${id}`, async () => {
    const detail = await api.sessions.get(id);
    const skill = await api.skills.get(detail.skillId).catch(() => null);
    return { detail, skillName: skill?.name ?? "削除されたスキル" };
  });
}

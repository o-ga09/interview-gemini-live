"use client";

import { api } from "@/lib/api/client";
import type { Profile } from "@/lib/api/types";
import { useResource } from "./use-resource";

/** プロフィール。未入力なら data は null。 */
export function useProfile() {
  return useResource<Profile | null>("profile", api.profile.get);
}

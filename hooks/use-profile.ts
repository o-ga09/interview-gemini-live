"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { Profile } from "@/lib/api/types";
import { queryKeys } from "./query-keys";
import { toResource } from "./resource";

/** プロフィール。未入力なら data は null。 */
export function useProfile() {
  return toResource(
    useQuery<Profile | null>({ queryKey: queryKeys.profile, queryFn: api.profile.get }),
  );
}

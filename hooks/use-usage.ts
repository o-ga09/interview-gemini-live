"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { type UsageView, toUsageView } from "@/lib/usage";
import { queryKeys } from "./query-keys";
import { toResource } from "./resource";

/** 今月の利用時間と上限(GET /api/usage)。 */
export function useUsage() {
  return toResource(
    useQuery<UsageView>({
      queryKey: queryKeys.usage.current(),
      queryFn: async () => toUsageView(await api.usage.get()),
    }),
  );
}

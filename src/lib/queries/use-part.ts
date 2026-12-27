"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { apiRequest } from "@/lib/auth/client";
import { useWorkspace } from "@/lib/workspace";
import { partFilter, partKey, type QueryScope } from "./keys";

/** The business and farm the signed-in person is looking at: what client data is kept under. */
export function useQueryScope(): QueryScope {
  const { businessId, farm, allFarms } = useWorkspace();
  return { businessId, farmId: allFarms ? null : (farm?.id ?? null) };
}

/**
 * One interactive part's data from an existing API read (a list with filters, a page of rows, a
 * sheet's choices): fetched when the part shows, kept under the business and farm, fetched again
 * when its arguments change. The part shows its skeleton while `isPending` and PartFailed on
 * `error`. Each area's hooks build on this, one per API read (src/lib/queries/<area>.ts).
 */
export function usePart<T>(
  part: string,
  path: string,
  { args = [], enabled = true }: { args?: unknown[]; enabled?: boolean } = {},
) {
  const scope = useQueryScope();
  return useQuery<T>({
    queryKey: partKey(scope, part, path, ...args),
    queryFn: () => apiRequest<T>(path, "GET"),
    enabled,
  });
}

/**
 * After a change: clears the parts it touched (`parts`), so each fetches afresh wherever it shows,
 * and refreshes the page's server parts, as screens already do with router.refresh().
 */
export function useRefreshParts() {
  const client = useQueryClient();
  const router = useRouter();
  const { businessId } = useQueryScope();
  return React.useCallback(
    async (...parts: string[]) => {
      router.refresh();
      await Promise.all(parts.map((part) => client.invalidateQueries(partFilter({ businessId }, part))));
    },
    [client, router, businessId],
  );
}

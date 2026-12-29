"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";

import { apiRequest } from "@/lib/auth/client";
import type { BatchOptions } from "@/lib/flows/options";
import { partKey } from "./keys";
import { useQueryScope } from "./use-part";

/**
 * What booking, editing, picking up or closing a batch chooses from (houses, hatcheries, the last
 * record), fetched when its sheet opens rather than with the page, and kept a moment for the next.
 * Gives the function that fetches it; it throws what the server said.
 */
export function useBatchOptions(batchId: string | null) {
  const client = useQueryClient();
  const scope = useQueryScope();
  return React.useCallback(() => {
    const path = `/api/flows/batch${batchId ? `?batchId=${encodeURIComponent(batchId)}` : ""}`;
    return client.fetchQuery({
      queryKey: partKey(scope, "batch-options", path),
      queryFn: () => apiRequest<BatchOptions>(path, "GET"),
      staleTime: 15_000,
    });
  }, [client, scope, batchId]);
}

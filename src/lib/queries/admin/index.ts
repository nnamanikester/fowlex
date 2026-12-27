"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { authRequest } from "@/lib/auth/client";

/**
 * The console's client data (17.12): each section of a screen asks its own request, shows as it
 * lands with its own skeleton and note, and a change refreshes only what it touched. Kept under
 * ["console", part, path]: Fowlex's own, never a business's workspace.
 */
export const consoleKey = (part: string, path?: string) =>
  (path === undefined ? ["console", part] : ["console", part, path]) as readonly unknown[];

/** One section's data from a console API read, fetched when it shows (and again when `path` changes). */
export function useConsolePart<T>(part: string, path: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery<T>({
    queryKey: consoleKey(part, path),
    queryFn: () => authRequest<T>(path, "GET"),
    enabled,
  });
}

/** After a change: fetches afresh every section of `parts`, wherever it shows. */
export function useRefreshConsole() {
  const client = useQueryClient();
  return React.useCallback(
    async (...parts: string[]) => {
      await Promise.all(parts.map((part) => client.invalidateQueries({ queryKey: consoleKey(part) })));
    },
    [client],
  );
}

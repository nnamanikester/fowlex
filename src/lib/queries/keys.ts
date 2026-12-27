/**
 * Where a part's client data is kept (React Query's keys): by business, then the farm in view
 * ("all" while every farm is), then the part and what it was asked with. Keying by business and
 * farm means switching either never shows another's numbers, and a change can clear one part
 * everywhere it shows, or every part of a farm.
 */
export type QueryScope = { businessId: string; farmId: string | null };

export const EVERY_FARM = "all";

/** The key of one part's data asked with `args` (a page, filters, an id). */
export function partKey(scope: QueryScope, part: string, ...args: unknown[]) {
  return ["part", scope.businessId, scope.farmId ?? EVERY_FARM, part, ...args] as const;
}

/** Every query of `part` in the business, on any farm and with any arguments. */
export function partFilter(scope: Pick<QueryScope, "businessId">, part: string) {
  return {
    predicate: (query: { queryKey: readonly unknown[] }) =>
      query.queryKey[0] === "part" && query.queryKey[1] === scope.businessId && query.queryKey[3] === part,
  };
}

/** A GET's address with its arguments, leaving out the empty ones: `/api/x?page=2&q=eggs`. */
export function withQuery(path: string, args: Record<string, string | number | boolean | null | undefined> = {}) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(args))
    if (value !== undefined && value !== null && value !== "") query.set(name, String(value));
  const text = query.toString();
  return text ? `${path}${path.includes("?") ? "&" : "?"}${text}` : path;
}

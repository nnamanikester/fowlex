// Safe for the browser: data only.

/** The campaign tags a link can carry (utm_source=facebook…), kept with a sign-up. */
export const SOURCE_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;
export type SourceKey = (typeof SOURCE_KEYS)[number];
export type Source = Partial<Record<SourceKey, string>>;

const MAX = 100;

/**
 * Where a sign-up came from, from whatever was sent: only the five campaign tags, each a trimmed
 * string of at most 100 characters; null when none is there. Anything else is dropped.
 */
export function sourceOf(input: unknown): Source | null {
  if (!input || typeof input !== "object") return null;
  const out: Source = {};
  for (const key of SOURCE_KEYS) {
    const value = (input as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim()) out[key] = value.trim().slice(0, MAX);
  }
  return Object.keys(out).length ? out : null;
}

/** The campaign tags in an address's query (a page's search params, or a URLSearchParams). */
export function sourceFromParams(
  params: URLSearchParams | Record<string, string | string[] | undefined>,
): Source | null {
  const get = (key: string) => (params instanceof URLSearchParams ? params.get(key) : [params[key]].flat()[0]);
  return sourceOf(Object.fromEntries(SOURCE_KEYS.map((k) => [k, get(k) ?? undefined])));
}

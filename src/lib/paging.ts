import { HttpError } from "@/lib/auth/guard";

/**
 * One way every list API pages: `?page=` (from 1) and `?size=` (rows a page), read by `pageAsk`,
 * answered with the page's rows and the total the filters match (`Paged`). A list is read a page
 * at a time from the database (`skipOf`, `.limit(size)`), never loaded whole and sliced.
 */
export const PAGE_SIZE = 50;
export const PAGE_MAX = 200;

export type PageAsk = { page: number; size: number };
export type Paged<T> = { rows: T[]; total: number; page: number; size: number };

/** The page asked for; 400 on one that can't be (a page below 1, a size above PAGE_MAX). */
export function pageAsk(params: URLSearchParams, { size: fallback = PAGE_SIZE }: { size?: number } = {}): PageAsk {
  const read = (name: "page" | "size", otherwise: number, most: number, message: string) => {
    const raw = params.get(name)?.trim();
    if (!raw) return otherwise;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > most) throw new HttpError(400, "invalid", message, name);
    return n;
  };
  return {
    page: read("page", 1, 1_000_000, "Ask for page 1 or later."),
    size: read("size", Math.min(fallback, PAGE_MAX), PAGE_MAX, `Ask for 1 to ${PAGE_MAX} rows a page.`),
  };
}

/** How many rows come before the page. */
export const skipOf = ({ page, size }: PageAsk) => (page - 1) * size;

/** A page of rows, with the total and where it is. */
export const pagedOf = <T>(rows: T[], total: number, ask: PageAsk): Paged<T> => ({ rows, total, ...ask });

/**
 * The page a server-rendered screen shows, from its address (`searchParams`): `?page=` by default,
 * or its own key when a screen has several lists. Never refuses: a page that can't be is the first.
 */
export function pageOfQuery(
  query: Record<string, string | string[] | undefined>,
  { key = "page", size = PAGE_SIZE }: { key?: string; size?: number } = {},
): PageAsk {
  return { page: pageParam(query[key]), size: Math.min(size, PAGE_MAX) };
}

/** One value of a page's `searchParams` (the first when repeated), undefined when empty. */
export const oneParam = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;

/**
 * The page a screen's address asks for (`searchParams.page`), for a server-rendered list: 1 when
 * unsaid or not a whole number from 1 (a screen never refuses, it opens the first page).
 */
export const pageParam = (v: string | string[] | undefined) => {
  const n = Number(oneParam(v));
  return Number.isInteger(n) && n >= 1 && n <= 1_000_000 ? n : 1;
};

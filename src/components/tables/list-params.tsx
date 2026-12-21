"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";

import { ServerPager } from "./server-pager";
import type { Sort } from "./table-model";

/**
 * A list the server pages keeps its filters, search and page in the address (`?page=&show=&q=`),
 * so a refresh, the back button or a shared link opens the same rows. `go` changes some of them:
 * any change but the page itself goes back to page 1. `pending` is true while the next page loads.
 * A screen with several lists gives each its own page key (`pageKey`, "page" by default), so one
 * list's filters move only its own page.
 */
export function useListParams(pageKey = "page") {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [pending, start] = React.useTransition();
  const go = React.useCallback(
    (next: Record<string, string | undefined>) => {
      const out = new URLSearchParams(params.toString());
      if (!(pageKey in next)) out.delete(pageKey);
      for (const [k, v] of Object.entries(next)) {
        if (v) out.set(k, v);
        else out.delete(k);
      }
      start(() => router.replace(out.size ? `${path}?${out}` : path, { scroll: false }));
    },
    [router, path, params, pageKey],
  );
  return { params, go, pending };
}

/** The search box of a list the server pages: typing waits a moment, then searches from page 1. */
export function ListSearch({
  label,
  placeholder,
  name = "q",
}: {
  /** What's searched, for screen readers ("Search invoices"). */
  label: string;
  placeholder: string;
  name?: string;
}) {
  const { params, go } = useListParams();
  const asked = params.get(name) ?? "";
  const [text, setText] = React.useState(asked);
  React.useEffect(() => {
    if (text.trim() === asked) return;
    const t = setTimeout(() => go({ [name]: text.trim() || undefined }), 300);
    return () => clearTimeout(t);
  }, [text, asked, go, name]);
  return (
    <label className="relative block min-w-[12rem] flex-1 basis-full sm:max-w-xs sm:basis-auto">
      <span className="sr-only">{label}</span>
      <Search
        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
        aria-hidden
      />
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        className="h-9 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-[16px] text-fg shadow-button placeholder:text-fg-subtle focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15 sm:text-sm"
      />
    </label>
  );
}

/** Previous and Next under a list the server pages, moving `?page=` in the address. */
export function ListPager({
  page,
  size,
  total,
  param = "page",
}: {
  page: number;
  size: number;
  total: number;
  /** The address's key for this list's page, when a screen has several lists. */
  param?: string;
}) {
  const { go } = useListParams(param);
  return (
    <ServerPager page={page} size={size} total={total} onPage={(p) => go({ [param]: p > 1 ? String(p) : undefined })} />
  );
}

/**
 * The order of a list the server pages, kept in the address (`?sort=&dir=`), for DataTable's
 * `server` prop: `sortable` are the columns the database can order by; choosing one goes back to
 * page 1, and the server is asked in that order. `csvHref` is the list's CSV route with the
 * address's filters, search and order (not its page): every row they match.
 */
export function useListSort(sortable: readonly string[], csvPath?: string) {
  const { params, go } = useListParams();
  const id = params.get("sort");
  const sort: Sort | undefined =
    id && sortable.includes(id) ? { id, dir: params.get("dir") === "desc" ? "desc" : "asc" } : undefined;
  const query = new URLSearchParams(params.toString());
  query.delete("page");
  return {
    sort,
    sortable,
    onSort: (next: Sort | undefined) => go({ sort: next?.id, dir: next?.dir }),
    csvHref: csvPath ? `${csvPath}${query.size ? `?${query}` : ""}` : undefined,
  };
}

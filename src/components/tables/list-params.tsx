"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";

import { ServerPager } from "./server-pager";

/**
 * A list the server pages keeps its filters, search and page in the address (`?page=&show=&q=`),
 * so a refresh, the back button or a shared link opens the same rows. `go` changes some of them:
 * any change but the page itself goes back to page 1. `pending` is true while the next page loads.
 */
export function useListParams() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [pending, start] = React.useTransition();
  const go = React.useCallback(
    (next: Record<string, string | undefined>) => {
      const out = new URLSearchParams(params.toString());
      if (!("page" in next)) out.delete("page");
      for (const [k, v] of Object.entries(next)) {
        if (v) out.set(k, v);
        else out.delete(k);
      }
      start(() => router.replace(out.size ? `${path}?${out}` : path, { scroll: false }));
    },
    [router, path, params],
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
export function ListPager({ page, size, total }: { page: number; size: number; total: number }) {
  const { go } = useListParams();
  return (
    <ServerPager page={page} size={size} total={total} onPage={(p) => go({ page: p > 1 ? String(p) : undefined })} />
  );
}

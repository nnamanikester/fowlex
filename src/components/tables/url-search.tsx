"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";

/**
 * Sets a server-rendered list's filters in the address (`null` or "" takes one out) and goes back
 * to its first page, keeping everything else there, so the server renders what's asked for.
 */
export function useUrlFilters(pageParam = "page") {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  return React.useCallback(
    (changes: Record<string, string | null | undefined>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(changes)) {
        if (v) next.set(k, v);
        else next.delete(k);
      }
      next.delete(pageParam);
      router.replace(next.size ? `${path}?${next}` : path, { scroll: false });
    },
    [router, path, params, pageParam],
  );
}

/**
 * The search box of a list the server searches: what's typed goes into the address (`?q=`) a
 * moment after typing stops, back on the first page.
 */
export function UrlSearch({
  value,
  label,
  placeholder,
  param = "q",
  pageParam = "page",
}: {
  value: string;
  label: string;
  placeholder: string;
  param?: string;
  pageParam?: string;
}) {
  const set = useUrlFilters(pageParam);
  const [text, setText] = React.useState(value);
  React.useEffect(() => {
    if (text.trim() === value) return;
    const t = setTimeout(() => set({ [param]: text.trim() || null }), 300);
    return () => clearTimeout(t);
  }, [text, value, param, set]);
  return (
    <label className="relative block min-w-0 flex-1 basis-full sm:max-w-xs sm:basis-auto">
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

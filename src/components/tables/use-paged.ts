"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { type AuthError, authRequest } from "@/lib/auth/client";

/**
 * A list the server pages, with its page and filters in the address (7.12): `useAddress` reads
 * and changes them, `useLoaded` reads the API for what they ask, keeping the last answer on
 * screen (marked `stale`) while the next one comes, and `useSearchBox` sends what's typed once
 * typing stops.
 */

/** The page in the address under `name`, from 1. */
export const pageIn = (params: URLSearchParams, name = "page") =>
  Math.max(1, Math.floor(Number(params.get(name))) || 1);

/**
 * The address's query, and `go` to change some of it without scrolling: an empty value leaves the
 * address, and so does page 1 (`page`, or any `…Page`), where a list starts.
 */
export function useAddress() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const query = params.toString();
  const go = React.useCallback(
    (next: Record<string, string | number | null | undefined>) => {
      const out = new URLSearchParams(query);
      for (const [k, v] of Object.entries(next)) {
        if (v === null || v === undefined || v === "" || (/^page$|Page$/.test(k) && Number(v) === 1)) out.delete(k);
        else out.set(k, String(v));
      }
      router.replace(out.size ? `${path}?${out}` : path, { scroll: false });
    },
    [router, path, query],
  );
  return { params, go };
}

/** What `url` answers, the answer before it while it loads (`stale`), and `reload`. */
export function useLoaded<D>(url: string) {
  const [loaded, setLoaded] = React.useState<{ url: string; data: D } | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  React.useEffect(() => {
    let live = true;
    authRequest<D>(url, "GET")
      .then((data) => {
        if (!live) return;
        setLoaded({ url, data });
        setFailure(null);
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [url]);
  const reload = React.useCallback(async () => {
    try {
      setLoaded({ url, data: await authRequest<D>(url, "GET") });
      setFailure(null);
    } catch (e) {
      setFailure(e as AuthError);
    }
  }, [url]);
  return { data: loaded?.data, stale: !!loaded && loaded.url !== url, failure, reload };
}

/** A search box's words, sent with `send` once typing stops (`wait` ms) and they differ from `current`. */
export function useSearchBox(current: string, send: (q: string) => void, wait = 300) {
  const [search, setSearch] = React.useState(current);
  const sendRef = React.useRef(send);
  React.useEffect(() => {
    sendRef.current = send;
  });
  React.useEffect(() => {
    if (search.trim() === current) return;
    const t = setTimeout(() => sendRef.current(search.trim()), wait);
    return () => clearTimeout(t);
  }, [search, current, wait]);
  return [search, setSearch] as const;
}

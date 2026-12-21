"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { ServerPager } from "./server-pager";

/**
 * ServerPager for a server-rendered list: moving page changes its key in the address (`?page=` by
 * default) and keeps every other filter there, so the server renders the page asked for.
 */
export function UrlPager({
  page,
  size,
  total,
  param = "page",
}: {
  page: number;
  size: number;
  total: number;
  param?: string;
}) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  return (
    <ServerPager
      page={page}
      size={size}
      total={total}
      onPage={(p) => {
        const next = new URLSearchParams(params.toString());
        if (p > 1) next.set(param, String(p));
        else next.delete(param);
        router.push(next.size ? `${path}?${next}` : path, { scroll: false });
      }}
    />
  );
}

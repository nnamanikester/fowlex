"use client";

import * as React from "react";

import { authRequest } from "@/lib/auth/client";

export type FoundBusiness = { id: string; name: string };

/**
 * Businesses matching what's typed (name, owner or email), a moment after typing stops. Only the
 * answer for the text as it is now is ever returned, never one still on screen from what was typed
 * before, so a quick click can't pick the wrong business. Empty while typing, or when it fails.
 */
export function useBusinessSearch(q: string, { on = true, limit = 6 }: { on?: boolean; limit?: number } = {}) {
  const [found, setFound] = React.useState<{ q: string; rows: FoundBusiness[] }>({ q: "", rows: [] });
  const text = q.trim();
  React.useEffect(() => {
    if (!on || !text) return;
    let live = true;
    const timer = setTimeout(() => {
      // Only the first few: one page of that many.
      authRequest<{ businesses: FoundBusiness[] }>(`/api/businesses?q=${encodeURIComponent(text)}&size=${limit}`, "GET")
        .then(
          (r) =>
            live && setFound({ q: text, rows: r.businesses.slice(0, limit).map((b) => ({ id: b.id, name: b.name })) }),
        )
        .catch(() => live && setFound({ q: text, rows: [] }));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [text, on, limit]);
  return on && text && found.q === text ? found.rows : [];
}

"use client";

import * as React from "react";
import { Home } from "lucide-react";
import { RollingNumber } from "@/components/onboarding/motion";

/** Houses drawn on the yard, at most this many; more show as "+N". */
export const YARD = 12;

/**
 * The farm's houses, built on screen as the count goes up: each new one settles in with a small
 * spring, the number above rolls. Only paint: the count is the field above.
 */
export function HouseYard({ count }: { count: number }) {
  const shown = Math.min(count, YARD);
  return (
    <div aria-hidden className="mt-6 rounded-2xl border border-line bg-surface-subtle/60 p-4">
      <p className="mb-3 text-sm font-semibold text-fg-muted">
        <RollingNumber value={count} /> {count === 1 ? "house" : "houses"} on your farm
      </p>
      <div className="flex min-h-12 flex-wrap items-end gap-2">
        {Array.from({ length: shown }, (_, i) => (
          <span
            key={i}
            className="ob-pop grid size-11 place-items-center rounded-xl bg-surface text-brand-fg shadow-card"
          >
            <Home className="size-6" strokeWidth={1.7} />
          </span>
        ))}
        {count > YARD && (
          <span
            key="more"
            className="ob-pop grid h-11 place-items-center rounded-xl px-3 text-sm font-semibold text-fg-muted"
          >
            +{count - YARD}
          </span>
        )}
      </div>
    </div>
  );
}

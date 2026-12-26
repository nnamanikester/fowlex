"use client";

import * as React from "react";

/** One step of the order: a real sequence, so it's numbered. */
export function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`step-${n}`} className="space-y-4">
      <h2 id={`step-${n}`} className="flex items-center gap-3 text-lg font-bold text-fg-heading">
        <span
          aria-hidden
          className="grid size-8 shrink-0 place-items-center rounded-full bg-charcoal text-sm text-white"
        >
          {n}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

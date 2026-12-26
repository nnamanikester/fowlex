"use client";

import * as React from "react";

export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="text-fg sm:text-right">{children}</dd>
    </div>
  );
}

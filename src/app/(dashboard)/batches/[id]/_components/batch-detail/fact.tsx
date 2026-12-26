"use client";

import * as React from "react";

export function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-subtle">{label}</dt>
      <dd className="num truncate font-medium text-fg">{value}</dd>
    </div>
  );
}

"use client";

import * as React from "react";

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-card">
      <h2 className="text-base font-bold text-fg-heading">{title}</h2>
      {children}
    </section>
  );
}

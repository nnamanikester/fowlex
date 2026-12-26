"use client";

import * as React from "react";

export function Card({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className="space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-card">
      <div>
        <h2 className="text-base font-bold text-fg-heading">{title}</h2>
        {description && <p className="mt-1 text-sm text-fg-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}

"use client";

// The pricing compare table (remodel R8): pointing at a plan's column (or tapping it) highlights that
// plan, and the rows where it differs from the plan before it stand out, so what changes between plans
// is plain. Without script the table reads as ever.
import * as React from "react";

export function CompareFocus({ children }: { children: React.ReactNode }) {
  const root = React.useRef<HTMLDivElement>(null);
  const focus = (col: number | null) => {
    const table = root.current?.querySelector("table");
    if (!table) return;
    if (col && col > 0) table.dataset.col = String(col);
    else delete table.dataset.col;
  };
  return (
    <div
      ref={root}
      className="s-compare-wrap"
      onPointerOver={(e) => focus((e.target as HTMLElement).closest<HTMLTableCellElement>("td,th")?.cellIndex ?? null)}
      onPointerLeave={() => focus(null)}
      onFocus={(e) => focus((e.target as HTMLElement).closest<HTMLTableCellElement>("td,th")?.cellIndex ?? null)}
    >
      {children}
    </div>
  );
}

"use client";

import type * as React from "react";

/** What's ticked, ticking every row that matches, clearing, and the page's buttons for them. */
export function BulkBar<T>({
  tickedRows,
  kept,
  tickAll,
  clear,
  actions,
}: {
  tickedRows: T[];
  kept: T[];
  tickAll: () => void;
  clear: () => void;
  actions: (rows: T[], clear: () => void) => React.ReactNode;
}) {
  return (
    <div
      role="region"
      aria-label="Ticked rows"
      className="flex flex-wrap items-center gap-2 rounded-xl border border-brand-line bg-brand-subtle px-3 py-2 text-sm"
    >
      <span className="font-semibold text-fg">{tickedRows.length.toLocaleString("en-NG")} ticked</span>
      {tickedRows.length < kept.length && (
        <button
          type="button"
          className="focus-ring rounded px-1 font-semibold text-brand-fg underline-offset-2 hover:underline"
          onClick={tickAll}
        >
          Tick all {kept.length.toLocaleString("en-NG")}
        </button>
      )}
      <button
        type="button"
        className="focus-ring rounded px-1 text-fg-muted underline-offset-2 hover:underline"
        onClick={clear}
      >
        Clear
      </button>
      <span className="ml-auto flex flex-wrap items-center gap-2">{actions(tickedRows, clear)}</span>
    </div>
  );
}

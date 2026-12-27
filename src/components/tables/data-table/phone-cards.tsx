"use client";

import type * as React from "react";

import { cn } from "@/lib/utils";

import { TickBox } from "./tick-box";
import { type Column, type RowProps, type Selectable } from "./types";

/** On a phone, each row as a card: its first column the title, the rest labelled pairs. */
export function PhoneCards<T>({
  label,
  shown,
  kept,
  visible,
  getRowId,
  open,
  onRowClick,
  ticked,
  tick,
  selectable,
  rowLabel,
  nothing,
  totals,
}: {
  label: string;
  shown: T[];
  kept: T[];
  visible: Column<T>[];
  getRowId: (row: T) => string;
  open: (row: T) => RowProps;
  onRowClick?: (row: T) => void;
  ticked: Set<string>;
  tick: (id: string) => void;
  selectable?: Selectable<T>;
  rowLabel?: (row: T) => string;
  nothing: React.ReactNode;
  totals: boolean;
}) {
  return (
    <ul aria-label={label} className="space-y-2 sm:hidden">
      {shown.map((row) => {
        const [title, ...others] = visible;
        const rest = others.filter((c) => c.onPhone !== false);
        return (
          <li
            key={getRowId(row)}
            data-row={getRowId(row)}
            {...open(row)}
            className={cn(
              "focus-ring rounded-xl border border-line bg-surface p-4 shadow-card",
              onRowClick && "cursor-pointer active:bg-surface-subtle",
              ticked.has(getRowId(row)) && "border-brand-line bg-brand-subtle/50",
            )}
          >
            <div className="flex items-start gap-3 font-semibold text-fg">
              {selectable && (
                <TickBox
                  label={`Tick ${selectable.label?.(row) ?? rowLabel?.(row) ?? "this row"}`}
                  checked={ticked.has(getRowId(row))}
                  onChange={() => tick(getRowId(row))}
                />
              )}
              <div className="min-w-0 flex-1">{title.cell(row)}</div>
            </div>
            {rest.length > 0 && (
              <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                {rest.map((c) => (
                  <div key={c.id} className="min-w-0">
                    <dt className="text-xs text-fg-muted">{c.header}</dt>
                    <dd className={cn("text-fg", c.align === "right" && "num")}>{c.cell(row)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </li>
        );
      })}
      {!shown.length && <li className="py-8 text-center text-sm text-fg-muted">{nothing}</li>}
      {totals && shown.length > 0 && (
        <li data-total className="rounded-xl border border-line bg-surface-subtle p-4">
          <p className="font-semibold text-fg">Total</p>
          <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            {visible
              .filter((c) => c.total)
              .map((c) => (
                <div key={c.id}>
                  <dt className="text-xs text-fg-muted">{c.header}</dt>
                  <dd className="num font-semibold text-fg">{c.total!(kept)}</dd>
                </div>
              ))}
          </dl>
        </li>
      )}
    </ul>
  );
}

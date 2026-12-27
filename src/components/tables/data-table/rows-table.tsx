"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";

import { type Sort } from "../table-model";
import { cn } from "@/lib/utils";

import { TickBox } from "./tick-box";
import { type Column, HIDE, type RowProps, type Selectable } from "./types";

/** The table: sortable headers that stay put, the rows, and the totals row. */
export function RowsTable<T>({
  cards,
  label,
  selectable,
  pageTicked,
  setTicked,
  shownIds,
  visible,
  shownSort,
  sortable,
  toggleSort,
  shown,
  kept,
  getRowId,
  open,
  onRowClick,
  keyboard,
  ticked,
  tick,
  rowLabel,
  compact,
  nothing,
  totals,
}: {
  cards: boolean;
  label: string;
  selectable?: Selectable<T>;
  pageTicked: boolean;
  setTicked: React.Dispatch<React.SetStateAction<Set<string>>>;
  shownIds: string[];
  visible: Column<T>[];
  shownSort: Sort | undefined;
  sortable: (c: Column<T>) => boolean;
  toggleSort: (id: string) => void;
  shown: T[];
  kept: T[];
  getRowId: (row: T) => string;
  open: (row: T) => RowProps;
  onRowClick?: (row: T) => void;
  keyboard: boolean;
  ticked: Set<string>;
  tick: (id: string) => void;
  rowLabel?: (row: T) => string;
  compact: boolean;
  nothing: React.ReactNode;
  totals: boolean;
}) {
  return (
    <div
      className={cn(
        // The header stays put while the rows scroll under it.
        "max-h-[min(75vh,52rem)] overflow-auto rounded-xl border border-line bg-surface shadow-card",
        cards && "hidden sm:block",
      )}
    >
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{label}</caption>
        <thead className="sticky top-0 z-[1] bg-surface-subtle">
          <tr>
            {selectable && (
              <th scope="col" className="w-10 border-b border-line py-2.5 pl-4">
                <TickBox
                  label={pageTicked ? "Untick this page" : "Tick this page"}
                  checked={pageTicked}
                  onChange={() =>
                    setTicked((t) => {
                      const next = new Set(t);
                      for (const id of shownIds)
                        if (pageTicked) next.delete(id);
                        else next.add(id);
                      return next;
                    })
                  }
                />
              </th>
            )}
            {visible.map((c) => {
              const dir = shownSort?.id === c.id ? shownSort.dir : undefined;
              return (
                <th
                  key={c.id}
                  scope="col"
                  aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined}
                  className={cn(
                    "whitespace-nowrap border-b border-line px-4 py-2.5 text-xs font-semibold text-fg-muted",
                    c.align === "right" ? "text-right" : "text-left",
                    c.hideBelow && HIDE[c.hideBelow],
                  )}
                >
                  {sortable(c) ? (
                    <button
                      type="button"
                      onClick={() => toggleSort(c.id)}
                      className={cn(
                        "focus-ring -mx-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:text-fg",
                        dir && "text-fg",
                      )}
                    >
                      {c.header}
                      {dir === "asc" ? (
                        <ArrowUp className="size-3.5" aria-hidden />
                      ) : dir === "desc" ? (
                        <ArrowDown className="size-3.5" aria-hidden />
                      ) : (
                        <ChevronsUpDown className="size-3.5 opacity-50" aria-hidden />
                      )}
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {shown.map((row) => (
            <tr
              key={getRowId(row)}
              data-row={getRowId(row)}
              {...open(row)}
              className={cn(
                "border-b border-line last:border-0",
                (onRowClick || keyboard) && "focus-ring",
                onRowClick && "cursor-pointer transition-colors hover:bg-surface-subtle",
                ticked.has(getRowId(row)) && "bg-brand-subtle/50",
              )}
            >
              {selectable && (
                <td className="w-10 py-2 pl-4 align-middle" onClick={(e) => e.stopPropagation()}>
                  <TickBox
                    label={`Tick ${selectable.label?.(row) ?? rowLabel?.(row) ?? "this row"}`}
                    checked={ticked.has(getRowId(row))}
                    onChange={() => tick(getRowId(row))}
                  />
                </td>
              )}
              {visible.map((c) => (
                <td
                  key={c.id}
                  className={cn(
                    "px-4 align-middle text-fg",
                    compact ? "py-2" : "py-3",
                    c.align === "right" && "num text-right",
                    c.hideBelow && HIDE[c.hideBelow],
                    c.className,
                  )}
                >
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
          {!shown.length && (
            <tr>
              <td
                colSpan={visible.length + (selectable ? 1 : 0)}
                className="px-4 py-10 text-center text-sm text-fg-muted"
              >
                {nothing}
              </td>
            </tr>
          )}
        </tbody>
        {totals && shown.length > 0 && (
          <tfoot className="sticky bottom-0 bg-surface-subtle font-semibold">
            <tr>
              {selectable && <td className="border-t border-line" />}
              {visible.map((c, i) => (
                <td
                  key={c.id}
                  className={cn(
                    "border-t border-line px-4 py-3 text-fg",
                    c.align === "right" && "num text-right",
                    c.hideBelow && HIDE[c.hideBelow],
                  )}
                >
                  {c.total ? c.total(kept) : i === 0 ? "Total" : null}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

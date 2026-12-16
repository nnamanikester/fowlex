"use client";

import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Columns3,
  Download,
  Search,
} from "lucide-react";

import { type ModelColumn, type Sort, tableCsv, tableView } from "./table-model";
import { Button } from "@/components/ui/button";
import { Popover } from "@/components/ui/popover";
import { Select } from "@/components/ui/select";
import { type CsvValue, downloadCsv } from "@/lib/csv";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";

export type Column<T> = {
  id: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  /** What the column sorts by. Omit to make it unsortable. Money sorts by kobo. */
  sortValue?: (row: T) => string | number | null;
  /** The column in search and CSV. Money exports as naira numbers, not formatted text. */
  csv?: (row: T) => CsvValue;
  /** Numbers and money align right, with tabular figures. */
  align?: "left" | "right";
  /** Hidden below this breakpoint in the table, so the essentials fit; phone cards show it. */
  hideBelow?: "sm" | "md" | "lg";
  /** Its total over every row the search keeps, in the totals row (and `totalCsv` in the CSV). */
  total?: (rows: T[]) => React.ReactNode;
  totalCsv?: (rows: T[]) => CsvValue;
  /** Off until someone turns it on under Columns. */
  defaultHidden?: boolean;
  /** False leaves it off the phone cards: for details the table has room for and a card doesn't. */
  onPhone?: boolean;
  className?: string;
};

const HIDE = { sm: "hidden sm:table-cell", md: "hidden md:table-cell", lg: "hidden lg:table-cell" } as const;

/**
 * The list every page uses: search, sortable headers, room for filters, columns to show or hide
 * (remembered in this browser), a totals row, pages of `pageSize`, CSV export of exactly what's
 * shown, row clicks and a header that stays put while the rows scroll. On a phone each row is a
 * card (its first column as the title, the rest as labelled pairs), unless `phone="scroll"` keeps
 * the table for figures read down a column, like a profit and loss by month.
 */
export function DataTable<T>({
  label,
  rows,
  columns,
  getRowId,
  search = true,
  searchPlaceholder = "Search",
  toolbar,
  pageSize = 20,
  initialSort,
  empty,
  csv,
  onRowClick,
  phone = "cards",
  rowLabel,
  filtered = false,
  density: initialDensity = "comfortable",
}: {
  /** How tall rows start ("compact" for ledgers); people can change it under Columns, remembered here. */
  density?: "comfortable" | "compact";
  /** The toolbar's filters are hiding some rows: an empty table says so, and keeps its toolbar. */
  filtered?: boolean;
  /** What the table lists, for screen readers ("Invoices"). */
  label: string;
  rows: T[];
  columns: Column<T>[];
  getRowId: (row: T) => string;
  search?: boolean;
  searchPlaceholder?: string;
  /** Filters and actions beside the search box. */
  toolbar?: React.ReactNode;
  pageSize?: number;
  initialSort?: Sort;
  /** Shown when there are no rows at all (a search with no matches says so itself). */
  empty?: React.ReactNode;
  /** Adds an Export CSV button; the file is named `${filename}.csv`. */
  csv?: { filename: string };
  onRowClick?: (row: T) => void;
  phone?: "cards" | "scroll";
  /** What a row is called when it opens, for screen readers ("Open INV-2026-0001"). */
  rowLabel?: (row: T) => string;
}) {
  const [query, setQuery] = React.useState("");
  const [sort, setSort] = React.useState<Sort | undefined>(initialSort);
  const [page, setPage] = React.useState(0);
  const [choosing, setChoosing] = React.useState(false);
  const panelId = React.useId();

  // Which columns are off, kept per table in this browser. The first column always shows.
  const defaults = columns.filter((c, i) => i > 0 && c.defaultHidden).map((c) => c.id);
  const [stored, store] = useStored(`fowlex:columns:${label}`, JSON.stringify(defaults));
  const hidden = React.useMemo(() => {
    try {
      const ids = JSON.parse(stored) as unknown;
      return new Set(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : defaults);
    } catch {
      return new Set(defaults);
    }
    // `defaults` only changes with the columns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored]);
  const visible = columns.filter((c, i) => i === 0 || !hidden.has(c.id));
  const [densityStored, storeDensity] = useStored(`fowlex:density:${label}`, initialDensity);
  const compact = densityStored === "compact";
  const toggle = (id: string) => {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    store(JSON.stringify([...next]));
  };

  const view = tableView(rows, columns as ModelColumn<T>[], { query, sort, page, pageSize });
  const { kept, shown, pages } = view;
  const current = view.page;
  const totals = visible.some((c) => c.total);

  const toggleSort = (id: string) => {
    setSort((s) => (s?.id !== id ? { id, dir: "asc" } : s.dir === "asc" ? { id, dir: "desc" } : undefined));
    setPage(0);
  };
  const exportCsv = () => downloadCsv(`${csv!.filename}.csv`, tableCsv(kept, visible as ModelColumn<T>[]));
  const open = onRowClick
    ? (row: T) => ({
        onClick: () => onRowClick(row),
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === "Enter" && e.target === e.currentTarget) onRowClick(row);
        },
        tabIndex: 0,
        "aria-label": rowLabel?.(row),
      })
    : () => ({});

  if (!rows.length && empty && !filtered) return <>{empty}</>;

  const nothing = query.trim() ? (
    <>Nothing matches &ldquo;{query}&rdquo;.</>
  ) : filtered ? (
    "Nothing matches these filters."
  ) : (
    "Nothing here yet."
  );
  const cards = phone === "cards";

  return (
    <div className="space-y-3">
      {(search || toolbar || csv || columns.length > 3) && (
        <div className="flex flex-wrap items-center gap-2">
          {search && (
            <label className="relative min-w-[12rem] flex-1 sm:max-w-xs">
              <span className="sr-only">Search {label.toLowerCase()}</span>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
                aria-hidden
              />
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
                placeholder={searchPlaceholder}
                className="h-9 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-[16px] text-fg shadow-button placeholder:text-fg-subtle focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15 sm:text-sm"
              />
            </label>
          )}
          {toolbar}
          {cards && columns.some((c) => c.sortValue) && (
            // Cards have no headers to tap: a phone sorts from here.
            <Select
              aria-label="Sort by"
              className="h-9 w-auto min-w-[10rem] sm:hidden"
              value={sort ? `${sort.id}:${sort.dir}` : ""}
              onChange={(e) => {
                const [id, dir] = e.target.value.split(":");
                setSort(id ? { id, dir: dir as Sort["dir"] } : undefined);
                setPage(0);
              }}
            >
              <option value="">Sort: as listed</option>
              {columns
                .filter((c) => c.sortValue)
                .flatMap((c) => [
                  <option key={`${c.id}:asc`} value={`${c.id}:asc`}>
                    {`${c.header}, ${c.align === "right" ? "low to high" : "A to Z"}`}
                  </option>,
                  <option key={`${c.id}:desc`} value={`${c.id}:desc`}>
                    {`${c.header}, ${c.align === "right" ? "high to low" : "Z to A"}`}
                  </option>,
                ])}
            </Select>
          )}
          <div className="ml-auto flex items-center gap-2">
            {columns.length > 3 && (
              <Popover
                open={choosing}
                onOpenChange={setChoosing}
                label={`Columns in ${label.toLowerCase()}`}
                className="w-60 p-2"
                anchor={
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-expanded={choosing}
                    aria-controls={choosing ? panelId : undefined}
                    onClick={() => setChoosing((o) => !o)}
                  >
                    <Columns3 /> Columns
                  </Button>
                }
              >
                <div id={panelId} className="p-1">
                  <label className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2 text-sm text-fg hover:bg-surface-subtle">
                    <input
                      type="checkbox"
                      checked={compact}
                      onChange={() => storeDensity(compact ? "comfortable" : "compact")}
                      className="size-4 accent-brand-solid"
                    />
                    Compact rows
                  </label>
                  <div aria-hidden className="mx-2 my-1 h-px bg-line" />
                  <fieldset className="space-y-1">
                    <legend className="px-2 pb-1 text-xs font-semibold text-fg-muted">Show columns</legend>
                    {columns.map((c, i) => (
                      <label
                        key={c.id}
                        className={cn(
                          "flex min-h-9 items-center gap-2.5 rounded-lg px-2 text-sm text-fg",
                          i === 0 ? "text-fg-subtle" : "cursor-pointer hover:bg-surface-subtle",
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={i === 0 || !hidden.has(c.id)}
                          disabled={i === 0}
                          onChange={() => toggle(c.id)}
                          className="size-4 accent-brand-solid"
                        />
                        {c.header}
                      </label>
                    ))}
                  </fieldset>
                </div>
              </Popover>
            )}
            {csv && (
              <Button
                variant="secondary"
                size="sm"
                onClick={exportCsv}
                disabled={!kept.length}
                reason="There's nothing to export."
              >
                <Download /> Export CSV
              </Button>
            )}
          </div>
        </div>
      )}

      {cards && (
        <ul aria-label={label} className="space-y-2 sm:hidden">
          {shown.map((row) => {
            const [title, ...others] = visible;
            const rest = others.filter((c) => c.onPhone !== false);
            return (
              <li
                key={getRowId(row)}
                {...open(row)}
                className={cn(
                  "focus-ring rounded-xl border border-line bg-surface p-4 shadow-card",
                  onRowClick && "cursor-pointer active:bg-surface-subtle",
                )}
              >
                <div className="font-semibold text-fg">{title.cell(row)}</div>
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
      )}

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
              {visible.map((c) => {
                const dir = sort?.id === c.id ? sort.dir : undefined;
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
                    {c.sortValue ? (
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
                {...open(row)}
                className={cn(
                  "border-b border-line last:border-0",
                  onRowClick && "focus-ring cursor-pointer transition-colors hover:bg-surface-subtle",
                )}
              >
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
                <td colSpan={visible.length} className="px-4 py-10 text-center text-sm text-fg-muted">
                  {nothing}
                </td>
              </tr>
            )}
          </tbody>
          {totals && shown.length > 0 && (
            <tfoot className="sticky bottom-0 bg-surface-subtle font-semibold">
              <tr>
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

      {kept.length > pageSize && (
        <div className="flex items-center justify-between gap-3 text-sm text-fg-muted">
          <span className="num" aria-live="polite">
            {current * pageSize + 1}–{Math.min((current + 1) * pageSize, kept.length)} of {kept.length}
          </span>
          <span className="flex gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPage(current - 1)}
              disabled={current === 0}
              aria-label="Previous page"
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPage(current + 1)}
              disabled={current >= pages - 1}
              aria-label="Next page"
            >
              <ChevronRight />
            </Button>
          </span>
        </div>
      )}
    </div>
  );
}

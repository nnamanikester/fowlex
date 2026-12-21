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
  MoreHorizontal,
  Search,
  SlidersHorizontal,
} from "lucide-react";

import { type ModelColumn, type Sort, tableCsv, tableView } from "./table-model";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem } from "@/components/ui/menu";
import { Sheet } from "@/components/ui/sheet";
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
  hideBelow?: "sm" | "md" | "lg" | "xl";
  /** Its total over every row the search keeps, in the totals row (and `totalCsv` in the CSV). */
  total?: (rows: T[]) => React.ReactNode;
  totalCsv?: (rows: T[]) => CsvValue;
  /** Off until someone turns it on under Columns. */
  defaultHidden?: boolean;
  /** False leaves it off the phone cards: for details the table has room for and a card doesn't. */
  onPhone?: boolean;
  className?: string;
};

const HIDE = {
  sm: "hidden sm:table-cell",
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell",
  xl: "hidden xl:table-cell",
} as const;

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
  selectable,
  keyboard = false,
  filterCount = 0,
  server,
}: {
  /**
   * A list the server pages (`rows` is one page): it's shown in the server's order, only the
   * `sortable` columns sort (each click asks the server, through `onSort`), and Export CSV
   * downloads `csvHref`, every row the filters and search match, not just this page.
   */
  server?: {
    sort?: Sort;
    sortable: readonly string[];
    onSort: (sort: Sort | undefined) => void;
    csvHref?: string;
  };
  /** How many of the toolbar's filters are on: the phone's Filters button says so. */
  filterCount?: number;
  /**
   * Rows can be ticked, a page or every row that matches at once, and acted on together: `actions`
   * gets the rows ticked and a way to clear them, and renders the bulk bar's buttons.
   */
  selectable?: { actions: (rows: T[], clear: () => void) => React.ReactNode; label?: (row: T) => string };
  /**
   * The keys of a list people work through: j and k move between rows, Enter opens one, x ticks it,
   * and / jumps to the search. For the one main table on a page.
   */
  keyboard?: boolean;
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
  const [ticked, setTicked] = React.useState<Set<string>>(new Set());
  const [filtering, setFiltering] = React.useState(false);
  const panelId = React.useId();
  const searchRef = React.useRef<HTMLInputElement>(null);
  const bodyRef = React.useRef<HTMLDivElement>(null);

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
  // The column the server sorts by always shows, so its arrow says what order the rows are in.
  const sortedBy = server?.sort?.id;
  const visible = columns.filter((c, i) => i === 0 || c.id === sortedBy || !hidden.has(c.id));
  const [densityStored, storeDensity] = useStored(`fowlex:density:${label}`, initialDensity);
  const compact = densityStored === "compact";
  const toggle = (id: string) => {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    store(JSON.stringify([...next]));
  };

  const view = server
    ? tableView(rows, columns as ModelColumn<T>[], { query: "", page: 0, pageSize: Math.max(1, rows.length) })
    : tableView(rows, columns as ModelColumn<T>[], { query, sort, page, pageSize });
  const shownSort = server ? server.sort : sort;
  const sortable = (c: Column<T>) => (server ? server.sortable.includes(c.id) : !!c.sortValue);
  const { kept, shown, pages } = view;
  const current = view.page;
  const totals = visible.some((c) => c.total);

  const nextSort = (s: Sort | undefined, id: string): Sort | undefined =>
    s?.id !== id ? { id, dir: "asc" } : s.dir === "asc" ? { id, dir: "desc" } : undefined;
  const chooseSort = (next: Sort | undefined) => {
    if (server) return server.onSort(next);
    setSort(next);
    setPage(0);
  };
  const toggleSort = (id: string) => chooseSort(nextSort(shownSort, id));
  const exportCsv = () => {
    if (server?.csvHref) {
      const a = Object.assign(document.createElement("a"), { href: server.csvHref, download: "" });
      document.body.append(a);
      a.click();
      a.remove();
      return;
    }
    downloadCsv(`${csv!.filename}.csv`, tableCsv(kept, visible as ModelColumn<T>[]));
  };

  // Ticked rows: only those still listed count (a filter can hide some).
  const keptIds = kept.map(getRowId);
  const tickedRows = kept.filter((r) => ticked.has(getRowId(r)));
  const shownIds = shown.map(getRowId);
  const pageTicked = shownIds.length > 0 && shownIds.every((id) => ticked.has(id));
  const tick = (id: string) =>
    setTicked((t) => {
      const next = new Set(t);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const clear = React.useCallback(() => setTicked(new Set()), []);

  // j/k, Enter, x and / (see `keyboard`): rows are the focusable ones in whichever layout shows.
  React.useEffect(() => {
    if (!keyboard) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        el.closest("input, textarea, select, [contenteditable=true], [role=dialog]")
      )
        return;
      const all = [...(bodyRef.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])];
      // The layout on screen (cards on a phone, the table otherwise); the table's rows where nothing is laid out.
      const laidOut = all.filter((r) => r.getClientRects().length > 0);
      const rowsHere = laidOut.length ? laidOut : all.filter((r) => r.tagName === "TR");
      const at = rowsHere.indexOf(document.activeElement as HTMLElement);
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "j" || e.key === "k") {
        if (!rowsHere.length) return;
        e.preventDefault();
        const next = at < 0 ? 0 : Math.min(rowsHere.length - 1, Math.max(0, at + (e.key === "j" ? 1 : -1)));
        rowsHere[next].focus();
      } else if (e.key === "x" && at >= 0 && selectable) {
        e.preventDefault();
        tick(rowsHere[at].dataset.row!);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [keyboard, selectable]);
  const open = onRowClick
    ? (row: T) => ({
        onClick: () => onRowClick(row),
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === "Enter" && e.target === e.currentTarget) onRowClick(row);
        },
        tabIndex: 0,
        "aria-label": rowLabel?.(row),
      })
    : (row: T) => (keyboard ? { tabIndex: 0, "aria-label": rowLabel?.(row) } : {});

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
            <label
              className={cn(
                "relative min-w-[12rem] flex-1 sm:max-w-xs",
                cards && toolbar && "basis-full sm:basis-auto",
              )}
            >
              <span className="sr-only">Search {label.toLowerCase()}</span>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
                aria-hidden
              />
              <input
                ref={searchRef}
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
          {/* On a phone the filters wait in a sheet behind one button, so the list starts near the top. */}
          {toolbar && <div className={cards ? "hidden sm:contents" : "contents"}>{toolbar}</div>}
          {cards && toolbar && (
            <Button variant="secondary" size="sm" className="sm:hidden" onClick={() => setFiltering(true)}>
              <SlidersHorizontal /> Filters{filterCount ? ` (${filterCount})` : ""}
            </Button>
          )}
          {cards && columns.some(sortable) && (
            // Cards have no headers to tap: a phone sorts from here.
            <Select
              aria-label="Sort by"
              className="h-9 w-auto min-w-[10rem] sm:hidden"
              value={shownSort ? `${shownSort.id}:${shownSort.dir}` : ""}
              onChange={(e) => {
                const [id, dir] = e.target.value.split(":");
                chooseSort(id ? { id, dir: dir as Sort["dir"] } : undefined);
              }}
            >
              <option value="">Sort: as listed</option>
              {columns.filter(sortable).flatMap((c) => [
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
              // Columns are the table's: cards on a phone have none to choose.
              <div className={cards ? "hidden sm:block" : undefined}>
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
              </div>
            )}
            {csv && (
              <div className={cards ? "hidden sm:block" : undefined}>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={exportCsv}
                  disabled={!kept.length}
                  reason="There's nothing to export."
                >
                  <Download /> Export CSV
                </Button>
              </div>
            )}
            {csv && cards && (
              <div className="sm:hidden">
                <Menu
                  label={`More for ${label.toLowerCase()}`}
                  align="end"
                  trigger={({ ref, ...props }) => (
                    <button
                      ref={ref}
                      type="button"
                      {...props}
                      aria-label={`More for ${label.toLowerCase()}`}
                      className="focus-ring grid size-9 place-items-center rounded-xl border border-line bg-surface text-fg-muted shadow-button"
                    >
                      <MoreHorizontal className="size-4" aria-hidden />
                    </button>
                  )}
                >
                  <MenuItem onSelect={exportCsv} disabled={!kept.length}>
                    Export CSV
                  </MenuItem>
                </Menu>
              </div>
            )}
          </div>
        </div>
      )}

      {cards && toolbar && (
        <Sheet open={filtering} onClose={() => setFiltering(false)} title="Filters" fit>
          <div className="flex flex-col items-stretch gap-3 [&>*]:w-full">{toolbar}</div>
          <Button changes={false} className="mt-6 w-full" onClick={() => setFiltering(false)}>
            Show {kept.length.toLocaleString("en-NG")}
          </Button>
        </Sheet>
      )}

      {selectable && tickedRows.length > 0 && (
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
              onClick={() => setTicked(new Set(keptIds))}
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
          <span className="ml-auto flex flex-wrap items-center gap-2">{selectable.actions(tickedRows, clear)}</span>
        </div>
      )}

      <div ref={bodyRef} className="contents">
        {cards && (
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

/** A row's tick box: clicking it never opens the row. */
function TickBox({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      className="size-4 cursor-pointer accent-brand-solid"
    />
  );
}

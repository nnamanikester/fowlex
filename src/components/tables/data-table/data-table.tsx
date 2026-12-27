"use client";

import * as React from "react";
import { Download, MoreHorizontal, Search, SlidersHorizontal } from "lucide-react";
import { type ModelColumn, type Sort, tableCsv, tableView } from "../table-model";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem } from "@/components/ui/menu";
import { Sheet } from "@/components/ui/sheet";
import { Select } from "@/components/ui/select";
import { downloadCsv } from "@/lib/csv";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";

import { BulkBar } from "./bulk-bar";
import { ColumnsPicker } from "./columns-picker";
import { Pager } from "./pager";
import { PhoneCards } from "./phone-cards";
import { RowsTable } from "./rows-table";
import { type Column } from "./types";
import { useRowKeys } from "./use-row-keys";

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
  useRowKeys({ keyboard, selectable, bodyRef, searchRef, tick });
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
                <ColumnsPicker
                  label={label}
                  choosing={choosing}
                  setChoosing={setChoosing}
                  panelId={panelId}
                  compact={compact}
                  storeDensity={storeDensity}
                  columns={columns}
                  hidden={hidden}
                  toggle={toggle}
                />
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
        <BulkBar
          tickedRows={tickedRows}
          kept={kept}
          tickAll={() => setTicked(new Set(keptIds))}
          clear={clear}
          actions={selectable.actions}
        />
      )}

      <div ref={bodyRef} className="contents">
        {cards && (
          <PhoneCards
            label={label}
            shown={shown}
            kept={kept}
            visible={visible}
            getRowId={getRowId}
            open={open}
            onRowClick={onRowClick}
            ticked={ticked}
            tick={tick}
            selectable={selectable}
            rowLabel={rowLabel}
            nothing={nothing}
            totals={totals}
          />
        )}

        <RowsTable
          cards={cards}
          label={label}
          selectable={selectable}
          pageTicked={pageTicked}
          setTicked={setTicked}
          shownIds={shownIds}
          visible={visible}
          shownSort={shownSort}
          sortable={sortable}
          toggleSort={toggleSort}
          shown={shown}
          kept={kept}
          getRowId={getRowId}
          open={open}
          onRowClick={onRowClick}
          keyboard={keyboard}
          ticked={ticked}
          tick={tick}
          rowLabel={rowLabel}
          compact={compact}
          nothing={nothing}
          totals={totals}
        />
      </div>

      {kept.length > pageSize && (
        <Pager current={current} pageSize={pageSize} total={kept.length} pages={pages} setPage={setPage} />
      )}
    </div>
  );
}

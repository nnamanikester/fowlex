/**
 * What a data table shows, worked out apart from drawing it (browser-safe): the rows a search
 * keeps, in the chosen order, a page of them, and the CSV of exactly what's shown (the columns
 * on, every row the search keeps in that order, and the totals).
 */
import { type CsvValue, toCsv } from "@/lib/csv";

export type Sort = { id: string; dir: "asc" | "desc" };

export type ModelColumn<T> = {
  id: string;
  header: string;
  sortValue?: (row: T) => string | number | null;
  csv?: (row: T) => CsvValue;
  /** The column's total over the rows the search keeps, for the CSV's last line. */
  totalCsv?: (rows: T[]) => CsvValue;
};

/** The rows a search keeps: every word somewhere in the row's searchable (CSV) columns. */
export function searchRows<T>(rows: T[], columns: ModelColumn<T>[], query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  const searchable = columns.filter((c) => c.csv);
  return rows.filter((row) => {
    const text = searchable
      .map((c) => String(c.csv!(row) ?? ""))
      .join(" ")
      .toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** Rows in a column's order. Empty values go last, whichever way it's sorted. */
export function sortRows<T>(rows: T[], columns: ModelColumn<T>[], sort: Sort | undefined) {
  const column = columns.find((c) => c.id === sort?.id);
  if (!column?.sortValue) return rows;
  // Each row's value once, not once per comparison.
  const keyed = rows.map((row) => ({ row, key: column.sortValue!(row) }));
  const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  keyed.sort((a, b) => {
    const x = a.key;
    const y = b.key;
    if (x === null || x === "") return y === null || y === "" ? 0 : 1;
    if (y === null || y === "") return -1;
    const order = typeof x === "number" && typeof y === "number" ? x - y : collator.compare(String(x), String(y));
    return sort!.dir === "asc" ? order : -order;
  });
  return keyed.map((k) => k.row);
}

export function tableView<T>(
  rows: T[],
  columns: ModelColumn<T>[],
  { query, sort, page, pageSize }: { query: string; sort?: Sort; page: number; pageSize: number },
) {
  const kept = sortRows(searchRows(rows, columns, query), columns, sort);
  const pages = Math.max(1, Math.ceil(kept.length / pageSize));
  const current = Math.min(Math.max(0, page), pages - 1);
  return { kept, pages, page: current, shown: kept.slice(current * pageSize, (current + 1) * pageSize) };
}

/** The CSV of what the table shows: the columns on, the rows kept in order, and a totals line. */
export function tableCsv<T>(kept: T[], visible: ModelColumn<T>[], label = "Total") {
  const cols = visible.filter((c) => c.csv);
  const body = kept.map((row) => cols.map((c) => c.csv!(row)));
  if (cols.some((c) => c.totalCsv))
    body.push(cols.map((c, i) => (c.totalCsv ? c.totalCsv(kept) : i === 0 ? label : "")));
  return toCsv(
    cols.map((c) => c.header),
    body,
  );
}

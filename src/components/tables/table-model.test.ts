import { describe, expect, it } from "vitest";

import { type ModelColumn, searchRows, sortRows, tableCsv, tableView } from "./table-model";

type Row = { id: number; customer: string; totalKobo: number; due: string | null };

const columns: ModelColumn<Row>[] = [
  { id: "id", header: "Invoice", csv: (r) => `INV-${r.id}`, sortValue: (r) => r.id },
  { id: "customer", header: "Customer", csv: (r) => r.customer, sortValue: (r) => r.customer },
  {
    id: "total",
    header: "Total (NGN)",
    csv: (r) => r.totalKobo / 100,
    sortValue: (r) => r.totalKobo,
    totalCsv: (rows) => rows.reduce((n, r) => n + r.totalKobo, 0) / 100,
  },
  { id: "due", header: "Due", csv: (r) => r.due, sortValue: (r) => r.due },
];

const NAMES = ["Grill Lounge", "Bukka Hut", "Eko Hotel", "Mama Cass", "Sky Lounge"];
const rows: Row[] = Array.from({ length: 1000 }, (_, i) => ({
  id: i + 1,
  customer: NAMES[i % 5],
  totalKobo: ((i * 7919) % 1000) * 10_000,
  due: i % 10 === 0 ? null : `2026-${String((i % 12) + 1).padStart(2, "0")}-15`,
}));

describe("tableView", () => {
  it("searches, sorts and pages 1,000 rows in under 100ms", () => {
    const started = performance.now();
    const v = tableView(rows, columns, { query: "lounge", sort: { id: "total", dir: "desc" }, page: 3, pageSize: 20 });
    const sortedAgain = tableView(rows, columns, {
      query: "",
      sort: { id: "customer", dir: "asc" },
      page: 49,
      pageSize: 20,
    });
    expect(performance.now() - started).toBeLessThan(100);
    // Grill Lounge and Sky Lounge: two in five.
    expect(v.kept).toHaveLength(400);
    expect(v.pages).toBe(20);
    expect(v.shown).toHaveLength(20);
    expect(v.shown.every((r) => r.customer.includes("Lounge"))).toBe(true);
    for (let i = 1; i < v.kept.length; i++) expect(v.kept[i - 1].totalKobo).toBeGreaterThanOrEqual(v.kept[i].totalKobo);
    expect(sortedAgain.shown.at(-1)!.customer).toBe("Sky Lounge");
  });

  it("keeps the page in range, and every search word must match", () => {
    expect(tableView(rows, columns, { query: "", page: 99, pageSize: 20 }).page).toBe(49);
    expect(tableView(rows, columns, { query: "", page: -1, pageSize: 20 }).page).toBe(0);
    expect(searchRows(rows, columns, "sky lounge")).toHaveLength(200);
    expect(searchRows(rows, columns, "inv-1000")).toEqual([rows[999]]);
    expect(tableView([], columns, { query: "", page: 0, pageSize: 20 })).toMatchObject({ pages: 1, shown: [] });
  });

  it("puts empty values last either way, and numbers in number order", () => {
    const some = [rows[0], rows[1], rows[10], rows[2]];
    expect(sortRows(some, columns, { id: "due", dir: "asc" }).at(-1)!.due).toBeNull();
    expect(sortRows(some, columns, { id: "due", dir: "desc" }).at(-1)!.due).toBeNull();
    expect(sortRows(some, columns, { id: "id", dir: "desc" }).map((r) => r.id)).toEqual([11, 3, 2, 1]);
    // Unsortable or unknown columns leave the order alone.
    expect(sortRows(some, columns, { id: "nope", dir: "asc" })).toBe(some);
    expect(sortRows(some, columns, undefined)).toBe(some);
  });
});

describe("tableCsv", () => {
  it("is exactly what the table shows: the columns on, the rows kept in order, and the totals", () => {
    const kept = tableView(rows.slice(0, 6), columns, {
      query: "lounge",
      sort: { id: "total", dir: "asc" },
      page: 0,
      pageSize: 2,
    }).kept;
    const shownColumns = columns.filter((c) => c.id !== "due");
    const lines = tableCsv(kept, shownColumns).replace(/^﻿/, "").trim().split(/\r?\n/);
    expect(lines[0]).toBe('"Invoice","Customer","Total (NGN)"');
    // Every row the search keeps, not just the page.
    expect(lines).toHaveLength(1 + kept.length + 1);
    expect(lines.slice(1, -1)).toEqual(kept.map((r) => `"INV-${r.id}","${r.customer}",${r.totalKobo / 100}`));
    expect(lines.at(-1)).toBe(`"Total","",${kept.reduce((n, r) => n + r.totalKobo, 0) / 100}`);
    // No totals: no totals line.
    expect(tableCsv(kept, columns.slice(0, 2)).trim().split(/\r?\n/)).toHaveLength(1 + kept.length);
  });
});

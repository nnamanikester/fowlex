import { AsyncLocalStorage } from "node:async_hooks";

import { describe, expect, it } from "vitest";

import { CSV_BATCH, csvDownload } from "./csv-stream";
import type { PageAsk } from "./paging";

/** The file as sent, its byte-order mark kept (so Excel shows ₦). */
const textOf = async (response: Response) =>
  new TextDecoder("utf-8", { ignoreBOM: true }).decode(await response.arrayBuffer());

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ name: i === 1 ? "=SUM(A1)" : `Row ${i}`, kobo: i }));

describe("a list as a CSV download", () => {
  it("streams every row a batch at a time, in the request's context, safe for spreadsheets", async () => {
    const all = rows(1_234);
    const asked: PageAsk[] = [];
    const business = new AsyncLocalStorage<string>();
    const seen: (string | undefined)[] = [];
    const response = business.run("b1", () =>
      csvDownload({
        filename: 'fowlex-"invoices"',
        header: ["Name", "Amount"],
        line: (r: { name: string; kobo: number }) => [r.name, r.kobo / 100],
        read: async (ask) => {
          asked.push(ask);
          seen.push(business.getStore());
          return all.slice((ask.page - 1) * ask.size, ask.page * ask.size);
        },
      }),
    );
    expect(response.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="fowlex-invoices.csv"');
    // Read outside the request's context, as the browser does: each batch still runs in it.
    const text = await textOf(response);
    const lines = text.split("\r\n");
    expect(lines[0]).toBe('﻿"Name","Amount"');
    expect(lines).toHaveLength(1 + 1_234 + 1);
    expect(lines[2]).toBe(`"'=SUM(A1)",0.01`);
    expect(lines[1_234]).toBe('"Row 1233",12.33');
    expect(asked).toEqual([1, 2, 3].map((page) => ({ page, size: CSV_BATCH })));
    expect(seen).toEqual(["b1", "b1", "b1"]);
  });

  it("asks once more after a full last batch, and sends just the header when nothing matches", async () => {
    let asks = 0;
    const full = csvDownload({
      filename: "x",
      header: ["A"],
      line: (n: number) => [n],
      batch: 2,
      read: async ({ page }) => {
        asks += 1;
        return page === 1 ? [1, 2] : [];
      },
    });
    expect(await textOf(full)).toBe('﻿"A"\r\n1\r\n2\r\n');
    expect(asks).toBe(2);
    const none = csvDownload({ filename: "x", header: ["A"], line: (n: number) => [n], read: async () => [] });
    expect(await textOf(none)).toBe('﻿"A"\r\n');
  });
});

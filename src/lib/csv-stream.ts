import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

import { csvLine, type CsvValue } from "@/lib/csv";
import type { PageAsk } from "@/lib/paging";

/** Rows read at a time for a download: memory stays flat however many rows match. */
export const CSV_BATCH = 500;

/**
 * A list as a CSV download, every row its filters, search and order match: read a batch at a time
 * from the database (`read`, the list's own paged reader) and streamed out as it's read, so a big
 * list never sits in memory. The batches run in the request's context (the signed-in business),
 * however late the browser asks for them.
 */
export function csvDownload<T>({
  filename,
  header,
  line,
  read,
  batch = CSV_BATCH,
}: {
  /** Without ".csv". */
  filename: string;
  header: string[];
  line: (row: T) => CsvValue[];
  read: (ask: PageAsk) => Promise<T[]>;
  batch?: number;
}) {
  const inContext = AsyncLocalStorage.snapshot();
  const encoder = new TextEncoder();
  let page = 1;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode("﻿" + csvLine(header)));
    },
    pull: (controller) =>
      inContext(async () => {
        const rows = await read({ page, size: batch });
        page += 1;
        if (rows.length) controller.enqueue(encoder.encode(rows.map((r) => csvLine(line(r))).join("")));
        if (rows.length < batch) controller.close();
      }),
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename.replace(/"/g, "")}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

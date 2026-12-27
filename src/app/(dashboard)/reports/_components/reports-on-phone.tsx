"use client";

import type * as React from "react";

import { ReportsBoard } from "./reports-board";
import { ReportView } from "./report-view";
import { Snapshotted } from "@/components/offline/snapshot-part";
import type { ReportTable } from "@/lib/reports/table";

/*
 * A report as this phone last saw it (docs/offline.md, "Money pages, reports and forecasts"): each
 * report and its options kept as it's drawn; with no signal, what was kept, "As of 09:14".
 */
type Where = { farm: string | null; at: string; asked: Record<string, string> };

export function ProfitOnPhone({ farm, at, asked, ...board }: Where & React.ComponentProps<typeof ReportsBoard>) {
  return (
    <Snapshotted snapshot={{ farm, part: "reports.profit", args: asked }} live={board} at={at}>
      {(b) => <ReportsBoard {...b} />}
    </Snapshotted>
  );
}

export function ReportOnPhone({ farm, at, asked, table }: Where & { table: ReportTable }) {
  return (
    <Snapshotted snapshot={{ farm, part: "reports.table", args: asked }} live={table} at={at}>
      {(t) => <ReportView table={t} />}
    </Snapshotted>
  );
}

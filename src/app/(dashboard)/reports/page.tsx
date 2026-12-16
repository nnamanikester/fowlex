import { Suspense } from "react";
import type { Metadata } from "next";

import { ReportControls } from "./_components/report-controls";
import { ReportsBoard } from "./_components/reports-board";
import { ReportView } from "./_components/report-view";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { formatRange } from "@/lib/dates";
import { addPnl, batchesPnl, periodPnl } from "@/lib/finance/pnl";
import { moneyScopeOf } from "@/lib/farms/service";
import { requestToday } from "@/lib/page-data";
import { buildReport, readOptions, reportFarm, REPORTS, type ReportKind } from "@/lib/reports/build";

export const metadata: Metadata = { title: "Reports" };

export default function ReportsPage({ searchParams }: PageProps<"/reports">) {
  return (
    <RequirePermission permission="finance.read">
      <PageHeader
        help="/reports"
        title="Reports"
        description="Profit and loss, cash flow, spending, sales, who owes what and payroll. Each one downloads as a spreadsheet or a PDF."
      />
      <Suspense fallback={<PageSkeleton />}>
        <Reports searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Reports({ searchParams }: Pick<PageProps<"/reports">, "searchParams">) {
  const raw = await searchParams;
  const params = new URLSearchParams(Object.entries(raw).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  // Links from before there were several reports.
  if (params.get("view") === "batches" && !params.has("by")) params.set("by", "batch");
  const user = await requireUser();
  const today = await requestToday();
  const report: ReportKind = REPORTS.includes(params.get("report") as ReportKind)
    ? (params.get("report") as ReportKind)
    : "profit";
  const options = readOptions(params, today);
  // The farm in view, or every farm (a business with one farm: the whole business).
  const scope = await moneyScopeOf(user);
  const controls = <ReportControls state={{ report, by: options.by, basis: options.basis }} period={options.period} />;

  let body: React.ReactNode;
  if (report === "profit" && options.by === "batch") {
    const [batches, farm] = await Promise.all([batchesPnl(scope, options.basis, today), reportFarm(scope)]);
    body = (
      <ReportsBoard
        by="batch"
        basis={options.basis}
        farm={farm}
        total={addPnl(batches)}
        months={[]}
        batches={batches}
      />
    );
  } else if (report === "profit" && options.by === "month") {
    // Profit is worked out in whole months: the period's, which the board names.
    const [pnl, farm] = await Promise.all([periodPnl(scope, options.period, options.basis, today), reportFarm(scope)]);
    body = (
      <ReportsBoard
        by="month"
        basis={options.basis}
        farm={farm}
        scope={formatRange(pnl)}
        total={pnl}
        months={pnl.months}
        batches={[]}
      />
    );
  } else {
    body = <ReportView table={await buildReport(scope, report, options)} />;
  }
  return (
    <div className="space-y-4">
      {controls}
      {body}
    </div>
  );
}

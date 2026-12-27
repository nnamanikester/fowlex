import { Suspense } from "react";
import type { Metadata } from "next";

import { ReportControls } from "./_components/report-controls";
import { ReportPart } from "./_components/report-part";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader, Part, TableSkeleton } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { requestToday } from "@/lib/page-data";
import { readOptions, REPORTS, type ReportKind } from "@/lib/reports/build";

export const metadata: Metadata = { title: "Reports" };

export default function ReportsPage({ searchParams }: PageProps<"/reports">) {
  return (
    <RequirePermission permission="finance.read">
      <PageHeader
        help="/reports"
        title="Reports"
        description="Profit and loss, cash flow, spending, sales, who owes what and payroll. Each one downloads as a spreadsheet or a PDF."
      />
      <Suspense fallback={<PageSkeleton title={false} cards={0} />}>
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
  return (
    <div className="space-y-4">
      <ReportControls state={{ report, by: options.by, basis: options.basis }} period={options.period} />
      <Part fallback={<TableSkeleton rows={10} />} label="The report">
        <ReportPart user={user} today={today} report={report} options={options} />
      </Part>
    </div>
  );
}

import { Suspense } from "react";
import type { Metadata } from "next";

import { FinancePart, WalletPart } from "./_components/finance-parts";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader, Part, StatCardSkeleton } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { readRange, wholeMonths } from "@/lib/analytics/period";
import { requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Finance" };

export default function FinancePage({ searchParams }: PageProps<"/finance">) {
  return (
    <RequirePermission permission="finance.read">
      <PageHeader
        help="/finance"
        title="Finance"
        description="Profit and loss, money in and out, where it goes, who owes whom, and the cash ahead: for the farm in view, or every farm."
      />
      <Suspense fallback={<PageSkeleton title={false} chart />}>
        <Finance searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Finance({ searchParams }: Pick<PageProps<"/finance">, "searchParams">) {
  const user = await requireUser();
  const today = await requestToday();
  const asked = readRange(await searchParams, today);
  // Profit and loss shares the farm's costs out month by month: a part month can't be cut.
  const period = wholeMonths(asked, today);
  const widened = period.from !== asked.from || period.to !== asked.to;
  return (
    <div className="space-y-6">
      <Part fallback={<StatCardSkeleton spark={false} />} label="The wallet">
        <WalletPart user={user} />
      </Part>
      <Part fallback={<PageSkeleton title={false} chart />} label="Profit and loss">
        <FinancePart user={user} today={today} period={period} asked={widened ? asked : null} />
      </Part>
    </div>
  );
}

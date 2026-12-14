import { Suspense } from "react";
import type { Metadata } from "next";

import { FinanceBoard } from "./_components/finance-board";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { readRange, wholeMonths } from "@/lib/analytics/period";
import { financeAnalytics } from "@/lib/finance/analytics";
import { moneyScopeOf } from "@/lib/farms/service";
import { reportFarm } from "@/lib/reports/build";
import { requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Finance" };

export default function FinancePage({ searchParams }: PageProps<"/finance">) {
  return (
    <RequirePermission permission="finance.read">
      <PageHeader
        title="Finance"
        description="Profit and loss, money in and out, where it goes, who owes whom, and the cash ahead: for the farm in view, or every farm."
      />
      <Suspense fallback={<PageSkeleton />}>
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
  const scope = await moneyScopeOf(user);
  const [data, farm] = await Promise.all([financeAnalytics(scope, period, today), reportFarm(scope)]);
  return <FinanceBoard data={data} asked={widened ? asked : null} farmName={scope.farmId ? farm : null} />;
}

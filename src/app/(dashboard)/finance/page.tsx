import { Suspense } from "react";
import type { Metadata } from "next";

import { FinanceBoard } from "./_components/finance-board";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { periodRange, readPeriod } from "@/lib/analytics/period";
import { financeAnalytics } from "@/lib/finance/analytics";
import { requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Finance" };

export default function FinancePage({ searchParams }: PageProps<"/finance">) {
  return (
    <RequirePermission permission="finance.read">
      <PageHeader
        title="Finance"
        description="Profit and loss, money in and out, where it goes, who owes whom, and the cash ahead."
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
  const period = periodRange(readPeriod((await searchParams).period), today);
  return <FinanceBoard data={await financeAnalytics(user.farmId, period, today)} />;
}

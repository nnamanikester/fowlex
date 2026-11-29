import { Suspense } from "react";
import type { Metadata } from "next";

import { SuppliersBoard } from "./_components/suppliers-board";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { readView } from "@/components/analytics";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { periodRange, readPeriod } from "@/lib/analytics/period";
import { requestToday } from "@/lib/page-data";
import { type SupplierAnalytics, supplierAnalytics } from "@/lib/suppliers/analytics";
import { listSuppliers } from "@/lib/suppliers/service";

export const metadata: Metadata = { title: "Suppliers" };

export default function SuppliersPage({ searchParams }: PageProps<"/suppliers">) {
  return (
    <RequirePermission permission="supplier.read">
      <PageHeader
        title="Suppliers"
        description="What the farm buys and from whom, what it owes and what prices are doing: then every supplier."
      />
      <Suspense fallback={<PageSkeleton />}>
        <Suppliers searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Suppliers({ searchParams }: Pick<PageProps<"/suppliers">, "searchParams">) {
  const query = await searchParams;
  const user = await requireUser();
  const today = await requestToday();
  const period = periodRange(readPeriod(query.period), today);
  const money = can(user.role, "expense.read");
  // Without the money, the list of suppliers alone: no spending leaves the server.
  const data: SupplierAnalytics = money
    ? await supplierAnalytics(user.farmId, period, today)
    : {
        rows: (await listSuppliers(user.farmId)).map((s) => ({
          ...s,
          spentKobo: 0,
          purchases: 0,
          paidKobo: 0,
          owedKobo: 0,
          sendingKobo: 0,
          oldestDays: null,
          lastPurchase: null,
        })),
        spentKobo: 0,
        previousSpentKobo: 0,
        purchases: 0,
        previousPurchases: 0,
        owedKobo: 0,
        sendingKobo: 0,
        paidKobo: 0,
        previousPaidKobo: 0,
        months: [],
        series: [],
        prices: [],
        payouts: [],
      };
  return (
    <SuppliersBoard
      data={data}
      period={period}
      view={readView(query.view)}
      query={query}
      canWrite={can(user.role, "supplier.write")}
      money={money}
    />
  );
}

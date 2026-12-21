import { Suspense } from "react";
import type { Metadata } from "next";

import { SuppliersBoard } from "./_components/suppliers-board";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { readView } from "@/components/analytics";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { readRange } from "@/lib/analytics/period";
import { requestToday } from "@/lib/page-data";
import { pageOfQuery, sortParam } from "@/lib/paging";
import { SUPPLIER_SORTS } from "@/lib/suppliers/sorts";
import { readSupplierFilters, supplierAnalytics, supplierList } from "@/lib/suppliers/analytics";
import { countSuppliers } from "@/lib/suppliers/service";

export const metadata: Metadata = { title: "Suppliers" };

export default function SuppliersPage({ searchParams }: PageProps<"/suppliers">) {
  return (
    <RequirePermission permission="supplier.read">
      <PageHeader
        help="/suppliers"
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
  const period = readRange(query, today);
  const money = can(user.role, "expense.read");
  const view = money ? readView(query.view) : "list";
  const filters = readSupplierFilters(query);
  // Without the money, the list of suppliers alone: no spending leaves the server.
  const [analytics, list, count] = await Promise.all([
    money && view === "analytics" ? supplierAnalytics(user.businessId, period, today) : null,
    view === "list"
      ? supplierList(user.businessId, {
          period,
          today,
          money,
          filters,
          ask: pageOfQuery(query),
          sort: sortParam(query.sort, query.dir, SUPPLIER_SORTS),
        })
      : null,
    countSuppliers(user.businessId),
  ]);
  return (
    <SuppliersBoard
      analytics={analytics}
      list={list}
      count={count}
      filters={filters}
      period={period}
      view={view}
      query={query}
      canWrite={can(user.role, "supplier.write")}
      money={money}
    />
  );
}

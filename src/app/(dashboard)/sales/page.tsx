import { Suspense } from "react";
import type { Metadata } from "next";

import { AnalyticsPart, OrdersPart, SellNowPart, ShopPart } from "./_components/sales-parts";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { readView } from "@/components/analytics";
import { ListCardSkeleton, PageHeader, Part } from "@/components/kit";
import { readRange } from "@/lib/analytics/period";
import { CHANNELS, type Channel } from "@/lib/sales/insights";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { requestToday } from "@/lib/page-data";
import { oneParam } from "@/lib/paging";
import { ORDER_STATUSES, type OrderStatus } from "@/lib/sales/rules";

export const metadata: Metadata = { title: "Sales" };

export default function SalesPage({ searchParams }: PageProps<"/sales">) {
  return (
    <RequirePermission permission="sales.read">
      <PageHeader
        help="/sales"
        title="Sales"
        description="Birds and money sold, prices, how orders come in and what's coming: then every order."
      />
      <Suspense fallback={<PageSkeleton title={false} />}>
        <Sales searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Sales({ searchParams }: Pick<PageProps<"/sales">, "searchParams">) {
  const user = await requireUser();
  const today = await requestToday();
  const query = await searchParams;
  const period = readRange(query, today);
  const view = readView(query.view);
  // The list's search, filters and page, from the address (anything unknown is left off).
  const status = oneParam(query.status);
  const channel = oneParam(query.channel);
  const filters = {
    status: ORDER_STATUSES.includes(status as OrderStatus) ? (status as OrderStatus) : undefined,
    channel: CHANNELS.includes(channel as Channel) ? (channel as Channel) : undefined,
    farm: oneParam(query.farm),
    q: oneParam(query.q),
  };
  const part = { user, today };
  return (
    <Part fallback={<PageSkeleton title={false} />} label="The orders">
      <OrdersPart
        {...part}
        period={period}
        view={view}
        query={query}
        filters={filters}
        openId={oneParam(query.open)}
        top={
          can(user.role, "sales.write") ? (
            <Part fallback={<ListCardSkeleton rows={2} />} label="Sell now">
              <SellNowPart {...part} />
            </Part>
          ) : undefined
        }
        analytics={
          view === "analytics" ? (
            <Part fallback={<PageSkeleton title={false} chart />} label="The sales analytics">
              <AnalyticsPart {...part} period={period} />
            </Part>
          ) : undefined
        }
        bottom={
          <Part fallback={null} label="The order page">
            <ShopPart user={user} />
          </Part>
        }
      />
    </Part>
  );
}

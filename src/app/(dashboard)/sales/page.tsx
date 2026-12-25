import { Suspense } from "react";
import type { Metadata } from "next";

import { SalesBoard } from "./_components/sales-board";
import { SellNow } from "./_components/sell-now";
import { ShopPanel } from "./_components/shop-panel";
import { sellable } from "./_components/sellable";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { readView } from "@/components/analytics";
import { PageHeader } from "@/components/kit";
import { readRange } from "@/lib/analytics/period";
import { comingSales, paymentMix } from "@/lib/sales/analytics";
import { CHANNELS, type Channel, salesInsights } from "@/lib/sales/insights";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { listBatches } from "@/lib/batches/service";
import { chicksInStock, eggTraysInStock } from "@/lib/inventory/movements";
import { eggTrayPrice } from "@/lib/layers/price";
import { listCustomers } from "@/lib/customers/service";
import { breakEvens } from "@/lib/batches/costs";
import { requestToday } from "@/lib/page-data";
import { oneParam, pageParam, sortParam } from "@/lib/paging";
import { ORDER_SORTS, ORDER_STATUSES, type OrderStatus } from "@/lib/sales/rules";
import { getOrder, orderSums, ordersForInsights, pageOrders } from "@/lib/sales/service";
import { paystackMode } from "@/lib/paystack/client";
import { sellable as freeBirds, shopSettings } from "@/lib/shop/service";

export const metadata: Metadata = { title: "Sales" };

export default function SalesPage({ searchParams }: PageProps<"/sales">) {
  return (
    <RequirePermission permission="sales.read">
      <PageHeader
        help="/sales"
        title="Sales"
        description="Birds and money sold, prices, how orders come in and what's coming: then every order."
      />
      <Suspense fallback={<PageSkeleton />}>
        <Sales searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Sales({ searchParams }: Pick<PageProps<"/sales">, "searchParams">) {
  const user = await requireUser();
  const now = await requestToday();
  const query = await searchParams;
  const period = readRange(query, now);
  // The list's search, filters and page, from the address (anything unknown is left off).
  const status = oneParam(query.status);
  const channel = oneParam(query.channel);
  const filters = {
    status: ORDER_STATUSES.includes(status as OrderStatus) ? (status as OrderStatus) : undefined,
    channel: CHANNELS.includes(channel as Channel) ? (channel as Channel) : undefined,
    farm: oneParam(query.farm),
    q: oneParam(query.q),
  };
  const openId = oneParam(query.open);
  const listed = { ...filters, farmId: filters.farm, period: { from: period.from, to: period.to } };
  const [orders, sums, forInsights, opened, customers, batches, shop, free, methods, coming, trays, chicks, trayPrice] =
    await Promise.all([
      pageOrders(
        user.businessId,
        listed,
        { page: pageParam(query.page), size: 50 },
        // A column's order from the address (anything it can't sort by is left off).
        sortParam(query.sort, query.dir, ORDER_SORTS),
      ),
      // The totals row: every order the filters match, not the page.
      orderSums(user.businessId, listed),
      ordersForInsights(user.businessId, { from: period.previous.from, to: period.to }),
      openId ? getOrder(user.businessId, openId) : null,
      listCustomers(user.businessId),
      listBatches(user.farmId, now),
      shopSettings(user.businessId),
      freeBirds(user.farmId, now),
      paymentMix(user.businessId, period.from, period.to),
      comingSales(user, now),
      eggTraysInStock(user.farmId),
      chicksInStock(user.farmId),
      eggTrayPrice(user.businessId, now),
    ]);
  const canSell = can(user.role, "sales.write");
  // What each batch must sell at to make back its costs: for those allowed to see what it cost.
  const floors =
    canSell && can(user.role, "expense.read")
      ? await breakEvens(
          user,
          batches.filter((b) => free.some((f) => f.id === b.id)),
          now,
        )
      : {};
  const walkInIds = customers.filter((c) => c.walkIn).map((c) => c.id);
  // An empty page says "No orders yet" only when there are none at all.
  const anyOrders = orders.total > 0 || (await pageOrders(user.businessId, {}, { page: 1, size: 1 })).total > 0;
  return (
    <SalesBoard
      insights={salesInsights(forInsights, walkInIds, period)}
      orders={orders}
      sums={sums}
      anyOrders={anyOrders}
      filters={filters}
      opened={opened}
      walkInIds={walkInIds}
      methods={methods}
      coming={coming}
      period={period}
      view={readView(query.view)}
      query={query}
      customers={customers.filter((c) => c.status === "active").map((c) => ({ id: c.id, name: c.name }))}
      batches={sellable(batches)}
      eggTrays={Math.max(0, Math.floor(trays))}
      chicksInStock={Math.max(0, chicks)}
      prices={shop.prices}
      trayPriceKobo={trayPrice}
      today={now}
      canWrite={canSell}
      top={
        canSell ? (
          <SellNow
            batches={free.map((b) => ({
              id: b.id,
              code: b.code,
              free: b.free,
              birdGrams: b.weightGrams,
              breakEven: floors[b.id] ?? null,
            }))}
            prices={shop.prices}
            eggs={{ trays: Math.max(0, Math.floor(trays)), trayPriceKobo: trayPrice }}
            chicks={Math.max(0, chicks)}
            customers={customers
              .filter((c) => c.status === "active" && !c.walkIn)
              .map((c) => ({ id: c.id, name: c.name }))}
            today={now}
            simulated={paystackMode() === "simulated"}
          />
        ) : undefined
      }
      bottom={<ShopPanel shop={shop} canWrite={canSell} />}
    />
  );
}

import { Suspense } from "react";
import type { Metadata } from "next";

import { SalesBoard } from "./_components/sales-board";
import { SellNow } from "./_components/sell-now";
import { ShopPanel } from "./_components/shop-panel";
import { sellable } from "./_components/sellable";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { readView } from "@/components/analytics";
import { PageHeader } from "@/components/kit";
import { periodRange, readPeriod } from "@/lib/analytics/period";
import { comingSales, paymentMix } from "@/lib/sales/analytics";
import { salesInsights } from "@/lib/sales/insights";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { listBatches } from "@/lib/batches/service";
import { chicksInStock, eggTraysInStock } from "@/lib/inventory/movements";
import { eggTrayPrice } from "@/lib/layers/price";
import { listCustomers } from "@/lib/customers/service";
import { breakEvens } from "@/lib/batches/costs";
import { requestToday } from "@/lib/page-data";
import { listOrders } from "@/lib/sales/service";
import { paystackMode } from "@/lib/paystack/client";
import { sellable as freeBirds, shopSettings } from "@/lib/shop/service";

export const metadata: Metadata = { title: "Sales" };

export default function SalesPage({ searchParams }: PageProps<"/sales">) {
  return (
    <RequirePermission permission="sales.read">
      <PageHeader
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
  const period = periodRange(readPeriod(query.period), now);
  const [orders, customers, batches, shop, free, methods, coming, trays, chicks, trayPrice] = await Promise.all([
    listOrders(user.farmId),
    listCustomers(user.farmId),
    listBatches(user.farmId, now),
    shopSettings(user.farmId),
    freeBirds(user.farmId, now),
    paymentMix(user.farmId, period.from, period.to),
    comingSales(user.farmId, now),
    eggTraysInStock(user.farmId),
    chicksInStock(user.farmId),
    eggTrayPrice(user.farmId, now),
  ]);
  const canSell = can(user.role, "sales.write");
  // What each batch must sell at to make back its costs: for those allowed to see what it cost.
  const floors =
    canSell && can(user.role, "expense.read")
      ? await breakEvens(
          user.farmId,
          batches.filter((b) => free.some((f) => f.id === b.id)),
          now,
        )
      : {};
  const walkInIds = customers.filter((c) => c.walkIn).map((c) => c.id);
  return (
    <SalesBoard
      insights={salesInsights(orders, walkInIds, period)}
      orders={orders}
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
      today={now}
      canWrite={canSell}
      openId={typeof query.open === "string" ? query.open : undefined}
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
            simulated={paystackMode() === "simulated"}
          />
        ) : undefined
      }
      bottom={<ShopPanel shop={shop} canWrite={canSell} />}
    />
  );
}

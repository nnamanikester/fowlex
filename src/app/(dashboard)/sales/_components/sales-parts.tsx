import { cache } from "react";

import { SalesAnalytics, SalesBoard, type OrderFilterValues } from "./sales-board";
import { SellNow } from "./sell-now";
import { ShopPanel } from "./shop-panel";
import { sellable } from "./sellable";
import type { View } from "@/components/analytics";
import type { PeriodRange } from "@/lib/analytics/period";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { breakEvens } from "@/lib/batches/costs";
import { listBatches } from "@/lib/batches/service";
import { listCustomers } from "@/lib/customers/service";
import { chicksInStock, eggTraysInStock } from "@/lib/inventory/movements";
import { eggTrayPrice } from "@/lib/layers/price";
import { pageParam, sortParam } from "@/lib/paging";
import { paystackMode } from "@/lib/paystack/client";
import { comingSales, paymentMix } from "@/lib/sales/analytics";
import { salesInsights } from "@/lib/sales/insights";
import { ORDER_SORTS } from "@/lib/sales/rules";
import { getOrder, orderSums, ordersForInsights, pageOrders } from "@/lib/sales/service";
import { sellable as freeBirds, shopSettings } from "@/lib/shop/service";

/**
 * The Sales page's parts (17.6): Sell now, the orders (paged, with their totals), the analytics and
 * the order page's panel, each loading on its own. What several parts read is read once a request.
 */
type Props = { user: CurrentUser; today: string };
type Query = Record<string, string | string[] | undefined>;

const customersOf = cache((businessId: string) => listCustomers(businessId));
const shopOf = cache((businessId: string) => shopSettings(businessId));
const batchesOf = cache((farmId: string, today: string) => listBatches(farmId, today));
const traysOf = cache((farmId: string) => eggTraysInStock(farmId));
const chicksOf = cache((farmId: string) => chicksInStock(farmId));
const trayPriceOf = cache((businessId: string, today: string) => eggTrayPrice(businessId, today));

/** Sell now: birds free to sell (with what each must fetch to cover its costs), eggs and chicks. */
export async function SellNowPart({ user, today }: Props) {
  const [free, shop, trays, chicks, trayPrice, customers, batches] = await Promise.all([
    freeBirds(user.farmId, today),
    shopOf(user.businessId),
    traysOf(user.farmId),
    chicksOf(user.farmId),
    trayPriceOf(user.businessId, today),
    customersOf(user.businessId),
    batchesOf(user.farmId, today),
  ]);
  // What each batch must sell at to make back its costs: for those allowed to see what it cost.
  const floors = can(user.role, "expense.read")
    ? await breakEvens(
        user,
        batches.filter((b) => free.some((f) => f.id === b.id)),
        today,
      )
    : {};
  return (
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
      customers={customers.filter((c) => c.status === "active" && !c.walkIn).map((c) => ({ id: c.id, name: c.name }))}
      today={today}
      simulated={paystackMode() === "simulated"}
    />
  );
}

/** The analytics: what sold, how orders came in and were paid, and the next 30 days. */
export async function AnalyticsPart({ user, today, period }: Props & { period: PeriodRange }) {
  const [forInsights, customers, methods, coming] = await Promise.all([
    ordersForInsights(user.businessId, { from: period.previous.from, to: period.to }),
    customersOf(user.businessId),
    paymentMix(user.businessId, period.from, period.to),
    comingSales(user, today),
  ]);
  const walkInIds = customers.filter((c) => c.walkIn).map((c) => c.id);
  return <SalesAnalytics insights={salesInsights(forInsights, walkInIds, period)} methods={methods} coming={coming} />;
}

/** The order page's panel and price list, under the list. */
export async function ShopPart({ user }: Pick<Props, "user">) {
  return <ShopPanel shop={await shopOf(user.businessId)} canWrite={can(user.role, "sales.write")} />;
}

/** The orders: a page of them with the totals row, and what a new order chooses from. */
export async function OrdersPart({
  user,
  today,
  period,
  view,
  query,
  filters,
  openId,
  top,
  analytics,
  bottom,
}: Props & {
  period: PeriodRange;
  view: View;
  query: Query;
  filters: OrderFilterValues;
  openId?: string;
  top: React.ReactNode;
  analytics: React.ReactNode;
  bottom: React.ReactNode;
}) {
  const listed = { ...filters, farmId: filters.farm, period: { from: period.from, to: period.to } };
  const [orders, sums, opened, customers, batches, shop, trays, chicks, trayPrice] = await Promise.all([
    pageOrders(
      user.businessId,
      listed,
      { page: pageParam(query.page), size: 50 },
      // A column's order from the address (anything it can't sort by is left off).
      sortParam(query.sort, query.dir, ORDER_SORTS),
    ),
    // The totals row: every order the filters match, not the page.
    orderSums(user.businessId, listed),
    openId ? getOrder(user.businessId, openId) : null,
    customersOf(user.businessId),
    batchesOf(user.farmId, today),
    shopOf(user.businessId),
    traysOf(user.farmId),
    chicksOf(user.farmId),
    trayPriceOf(user.businessId, today),
  ]);
  // An empty page says "No orders yet" only when there are none at all.
  const anyOrders = orders.total > 0 || (await pageOrders(user.businessId, {}, { page: 1, size: 1 })).total > 0;
  return (
    <SalesBoard
      analytics={analytics}
      orders={orders}
      sums={sums}
      anyOrders={anyOrders}
      filters={filters}
      opened={opened}
      walkInIds={customers.filter((c) => c.walkIn).map((c) => c.id)}
      period={period}
      view={view}
      query={query}
      customers={customers.filter((c) => c.status === "active").map((c) => ({ id: c.id, name: c.name }))}
      batches={sellable(batches)}
      eggTrays={Math.max(0, Math.floor(trays))}
      chicksInStock={Math.max(0, chicks)}
      prices={shop.prices}
      trayPriceKobo={trayPrice}
      today={today}
      canWrite={can(user.role, "sales.write")}
      top={top}
      bottom={bottom}
    />
  );
}

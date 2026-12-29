"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bird, CalendarClock, ChevronRight, Plus, ShoppingCart, Tag, TrendingUp } from "lucide-react";
import { toast } from "sonner";

import { OrderFlow } from "./order-flow";
import { type BatchOption, type CustomerOption, OrderSheet } from "./order-sheet";
import { PeriodPicker, type View, ViewTabs } from "@/components/analytics";
import { FarmFilter, farmNameOf } from "@/components/farm-choice";
import { BreakdownBar, StackChart, TrendChart } from "@/components/charts";
import { EmptyState, Fab, FilterMenu, MetricCard, Panel } from "@/components/kit";
import { type Column, DataTable } from "@/components/tables/data-table";
import { ListPager, ListSearch, useListParams, useListSort } from "@/components/tables/list-params";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { delta } from "@/lib/analytics/change";
import { type PeriodRange } from "@/lib/analytics/period";
import { formatRange } from "@/lib/dates";
import { formatNaira } from "@/lib/money";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, type PaymentMethod } from "@/lib/payments/rules";
import type { ComingSale } from "@/lib/sales/analytics";
import {
  type Channel,
  CHANNEL_LABELS,
  CHANNELS,
  channelOf,
  orderBirds,
  type SalesInsights,
  soldOn,
} from "@/lib/sales/insights";
import { ORDER_SORTS, ORDER_STATUS_LABELS, ORDER_STATUSES, ORDER_TONE, type OrderStatus } from "@/lib/sales/rules";
import type { OrderSums, OrderView } from "@/lib/sales/service";
import type { PriceOption } from "@/lib/shop/prices";
import type { Paged } from "@/lib/paging";
import { refreshWhenOnline } from "@/lib/offline/outbox";
import { useWorkspace } from "@/lib/workspace";
import { Figure } from "../../reports/_components/reports-board";
import { useAnalyticsView } from "@/components/analytics/use-analytics-view";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;
const day = (d: string) => formatRange({ from: d, to: d });
const n = (x: number) => x.toLocaleString("en-NG");

/**
 * Sales: first what was sold (birds and money against the period before, prices, how orders came
 * in and how customers paid, what's still to deliver, and the next 30 days from the batches
 * heading to sale), then every order in the period, and every one still to deliver, in a table
 * the server pages (its filters and page in the address).
 */
export function SalesBoard({
  analytics,
  orders,
  sums,
  anyOrders,
  filters,
  opened,
  walkInIds,
  period,
  view,
  query,
  customers,
  batches,
  eggTrays = 0,
  chicksInStock = 0,
  prices = [],
  trayPriceKobo = null,
  today,
  canWrite,
  top,
  bottom,
}: {
  /** The analytics view (SalesAnalytics), its own part: it loads on its own. */
  analytics?: React.ReactNode;
  /** The page of orders shown: the period's, and every one still to deliver. */
  orders: Paged<OrderView>;
  /** Birds and money over every order the filters match, for the table's totals row. */
  sums: OrderSums;
  /** Whether the business has any order at all (an empty list then says "No orders yet"). */
  anyOrders: boolean;
  filters: OrderFilterValues;
  /** An order to open at once (from the new-order email), fetched on its own. */
  opened?: OrderView | null;
  walkInIds: string[];
  period: PeriodRange;
  view: View;
  query: Record<string, string | string[] | undefined>;
  customers: CustomerOption[];
  batches: BatchOption[];
  /** Trays of eggs and day-old chicks in stock: an order can be for these alone. */
  eggTrays?: number;
  chicksInStock?: number;
  /** The farm's prices (the usual one first) and its usual price a tray, for a new order. */
  prices?: PriceOption[];
  trayPriceKobo?: number | null;
  today: string;
  canWrite: boolean;
  /** Sell now, above both views. */
  top?: React.ReactNode;
  /** The order page and price list, under the list. */
  bottom?: React.ReactNode;
}) {
  // Without analytics in the plan, the list is the page.
  view = useAnalyticsView(view);
  const router = useRouter();
  const [open, setOpen] = React.useState<OrderView | "new" | "full" | null>(opened ?? null);
  // With no customers saved, the order's first question adds one.
  const reason =
    !batches.length && !eggTrays && !chicksInStock ? "There's nothing to sell: no birds, eggs or day-old chicks." : "";
  const add = canWrite ? (
    <Button size="sm" disabled={!!reason} reason={reason} onClick={() => setOpen("new")}>
      <Plus /> New order
    </Button>
  ) : undefined;

  return (
    <div className="space-y-4">
      {top}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <ViewTabs view={view} listLabel="Orders" path="/sales" query={query} />
        </div>
        {add}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker period={period} />
      </div>

      {view === "analytics" ? (
        (analytics ?? null)
      ) : (
        <>
          <OrderTable
            orders={orders.rows}
            sums={sums}
            walkIn={new Set(walkInIds)}
            onOpen={setOpen}
            filters={filters}
            empty={
              <Panel>
                <EmptyState
                  icon={<ShoppingCart />}
                  title={anyOrders ? "No orders in this period" : "No orders yet"}
                  description={
                    anyOrders
                      ? "Choose a longer period to see more."
                      : "Book what a customer is buying: which batch, how many birds and the day. Delivered, the birds come off the batch."
                  }
                  action={add}
                />
              </Panel>
            }
          />
          <ListPager page={orders.page} size={orders.size} total={orders.total} />
          {bottom}
        </>
      )}

      {canWrite && !reason && <Fab label="New order" icon={<Plus />} onClick={() => setOpen("new")} />}
      {open === "new" && (
        <OrderFlow
          customers={customers}
          batches={batches}
          eggTrays={eggTrays}
          trayPriceKobo={trayPriceKobo}
          chicksInStock={chicksInStock}
          prices={prices}
          today={today}
          onClose={() => setOpen(null)}
          onFull={() => setOpen("full")}
          onSaved={(message) => {
            setOpen(null);
            toast.success(message);
            refreshWhenOnline(router);
          }}
        />
      )}
      {open && open !== "new" && (
        <OrderSheet
          order={open === "full" ? null : open}
          customers={customers}
          batches={batches}
          chicksInStock={chicksInStock}
          today={today}
          canWrite={canWrite}
          onClose={() => setOpen(null)}
          onSaved={(message) => {
            setOpen(null);
            toast.success(message);
            refreshWhenOnline(router);
          }}
        />
      )}
    </div>
  );
}

/** The analytics view: what sold and for how much, how orders came in and were paid, and the next 30 days. */
export function SalesAnalytics({
  insights: s,
  methods,
  coming,
}: {
  insights: SalesInsights;
  methods: Record<PaymentMethod, number>;
  coming: ComingSale[];
}) {
  const vs = "vs the period before";
  const comingKobo = coming.reduce((t, c) => t + (c.salesKobo ?? 0), 0);
  const priced = coming.some((c) => c.salesKobo !== null);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Sold"
          icon={<TrendingUp />}
          value={<Figure kobo={s.kobo} />}
          valueText={formatNaira(s.kobo)}
          delta={delta(s.kobo, s.previousKobo)}
          comparedTo={vs}
          hint={`${n(s.orders)} order${s.orders === 1 ? "" : "s"} delivered`}
          spark={s.months.map((m) => m.kobo)}
          href="/sales?view=list"
          action="Open the order list"
        />
        <MetricCard
          label="Birds sold"
          icon={<Bird />}
          value={n(s.birds)}
          delta={delta(s.birds, s.previousBirds)}
          comparedTo={vs}
          hint="On delivered orders"
          spark={s.months.map((m) => m.birds)}
          href="/sales?view=list"
          action="Open the order list"
        />
        <MetricCard
          label="Price a bird"
          icon={<Tag />}
          value={s.perBirdKobo === null ? "–" : <Figure kobo={s.perBirdKobo} />}
          valueText={s.perBirdKobo === null ? "None sold" : formatNaira(s.perBirdKobo)}
          delta={s.perBirdKobo === null ? null : delta(s.perBirdKobo, s.previousPerBirdKobo)}
          comparedTo={vs}
          hint="Delivery charges left out"
          href="/sales?view=list"
          action="Open the order list"
        />
        <MetricCard
          label="To deliver"
          icon={<CalendarClock />}
          value={n(s.pendingBirds)}
          hint={`${n(s.pendingOrders)} order${s.pendingOrders === 1 ? "" : "s"}, ${formatNaira(s.pendingKobo)}`}
          href="/sales?view=list"
          action="Open the order list"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Sales by month" description="Money from orders delivered each month.">
          <TrendChart
            title="Money sold by month"
            data={s.months.map((m) => ({ label: short(m.month), sold: m.kobo }))}
            series={[{ key: "sold", label: "Sold" }]}
          />
        </Panel>
        <Panel title="Birds by month" description="Birds on the orders delivered each month.">
          <StackChart
            title="Birds sold by month"
            unit="count"
            data={s.months.map((m) => ({ label: short(m.month), birds: m.birds }))}
            series={[{ key: "birds", label: "Birds" }]}
          />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Prices"
          description="What a bird fetched each month, and a kg on weighed orders priced by weight."
        >
          <TrendChart
            title="Price a bird and a kg, by month"
            data={s.months.map((m) => ({ label: short(m.month), bird: m.perBirdKobo, kg: m.perKgKobo }))}
            series={[
              { key: "bird", label: "A bird", dots: true },
              { key: "kg", label: "A kg", dots: true },
            ]}
          />
        </Panel>
        <div className="space-y-4">
          <Panel
            title="How orders came in"
            description="Delivered in the period: by the farm, on the order page, or walk-ins."
          >
            <BreakdownBar
              title="Sales by how the order came in"
              parts={CHANNELS.map((c) => ({ label: CHANNEL_LABELS[c], value: s.channels[c].kobo }))}
            />
          </Panel>
          <Panel title="How they paid" description="Payments received in the period.">
            <BreakdownBar
              title="Payments by how they paid"
              parts={PAYMENT_METHODS.map((m) => ({ label: PAYMENT_METHOD_LABELS[m], value: methods[m] }))}
            />
          </Panel>
        </div>
      </div>

      <Panel
        title="The next 30 days"
        description={
          coming.length
            ? `${n(coming.reduce((t, c) => t + c.birds, 0))} birds from ${n(coming.length)} batch${coming.length === 1 ? "" : "es"} reach their selling age${priced ? `, about ${formatNaira(comingKobo)} at today's price` : ""}.`
            : "No batch reaches its selling age in the next 30 days."
        }
        actions={
          <Link href="/forecasts" className="focus-ring rounded-md text-sm font-semibold text-brand-fg">
            Forecasts
          </Link>
        }
        flush
      >
        {coming.length > 0 && (
          <ul className="divide-y divide-line">
            {coming.map((c) => (
              <li key={c.batchId}>
                <Link
                  href={`/batches/${c.batchId}`}
                  className="focus-ring flex items-center gap-3 px-5 py-3 hover:bg-surface-subtle"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-mono font-semibold text-fg">{c.code}</span>
                    <span className="block text-xs text-fg-muted">
                      {c.daysLeft ? `${day(c.saleOn)}, in ${n(c.daysLeft)} days` : "Ready now"} · {n(c.birds)} birds
                    </span>
                  </span>
                  <span className="num font-semibold text-fg">
                    {c.salesKobo === null ? "–" : formatNaira(c.salesKobo)}
                  </span>
                  <ChevronRight className="size-4 text-fg-subtle" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

/** The Sales list's search and filters, as the address has them. */
export type OrderFilterValues = { status?: OrderStatus; channel?: Channel; farm?: string; q?: string };

/**
 * One page of orders, in the server's order (still to deliver first, soonest first, then newest,
 * or the column chosen). Its search, filters and order are the server's: each change asks for
 * page 1 of what matches, and Export CSV downloads every order that matches.
 */
export function OrderTable({
  orders,
  sums,
  walkIn,
  onOpen,
  empty,
  filters,
}: {
  orders: OrderView[];
  /** Birds and money over every order the filters match (the totals row), not the page. */
  sums: OrderSums;
  walkIn: Set<string>;
  onOpen: (o: OrderView) => void;
  empty: React.ReactNode;
  filters: OrderFilterValues;
}) {
  const { go } = useListParams();
  // Number, day, total and status sort every order on the server; Export CSV is every one that matches.
  const server = useListSort(ORDER_SORTS, "/api/sales/csv");
  // With more than one farm, each order says whose birds it sells (its batch lines' farms).
  const { farms } = useWorkspace();
  const farmsOf = (o: OrderView) =>
    (o.farmIds ?? [])
      .map((id) => farmNameOf(farms, id))
      .filter(Boolean)
      .join(", ");
  const columns: Column<OrderView>[] = [
    {
      id: "customer",
      header: "Order",
      cell: (o) => (
        <span className="block min-w-0">
          <span className="block truncate font-semibold text-fg">{o.customerName}</span>
          <span className="block truncate text-xs font-normal text-fg-muted">
            {o.number}
            {o.contract && ` · ${o.contract.number}`}
          </span>
        </span>
      ),
      sortValue: (o) => o.customerName,
      csv: (o) => o.customerName,
    },
    {
      id: "number",
      header: "Number",
      cell: (o) => <span className="whitespace-nowrap font-mono text-xs">{o.number}</span>,
      sortValue: (o) => o.number,
      csv: (o) => o.number,
      defaultHidden: true,
      onPhone: false,
    },
    {
      id: "date",
      header: "Delivery",
      cell: (o) => (
        <span className="whitespace-nowrap">
          {day(soldOn(o))}
          {o.deliveredOn && o.deliveredOn !== o.deliveryDate && (
            <span className="block text-xs text-fg-muted">Booked for {day(o.deliveryDate)}</span>
          )}
        </span>
      ),
      sortValue: (o) => soldOn(o),
      csv: (o) => soldOn(o),
    },
    {
      id: "birds",
      header: "Birds",
      align: "right",
      cell: (o) => (
        <span>
          {n(orderBirds(o))}
          <span className="block text-xs text-fg-muted">{[...new Set(Object.values(o.batchCodes))].join(", ")}</span>
        </span>
      ),
      sortValue: (o) => orderBirds(o),
      csv: (o) => orderBirds(o),
      total: () => n(sums.birds),
      totalCsv: () => sums.birds,
    },
    {
      id: "channel",
      header: "Came in",
      cell: (o) => {
        const c = channelOf(o, walkIn);
        return c === "online" ? (
          <Badge tone="brand">Online</Badge>
        ) : c === "walkIn" ? (
          <Badge>Walk-in</Badge>
        ) : (
          <span className="text-xs text-fg-muted">Farm</span>
        );
      },
      sortValue: (o) => channelOf(o, walkIn),
      csv: (o) => CHANNEL_LABELS[channelOf(o, walkIn)],
      hideBelow: "lg",
    },
    ...(farms.length > 1
      ? [
          {
            id: "farm",
            header: "Farm",
            cell: (o: OrderView) =>
              farmsOf(o) ? <span className="text-xs">{farmsOf(o)}</span> : <span className="text-fg-subtle">–</span>,
            sortValue: farmsOf,
            csv: farmsOf,
            hideBelow: "lg" as const,
            onPhone: false,
          },
        ]
      : []),
    {
      id: "total",
      header: "Total",
      align: "right",
      className: "whitespace-nowrap",
      cell: (o) => (
        <span>
          {formatNaira(o.totalKobo)}
          {o.deliveryKobo > 0 && (
            <span className="block text-xs text-fg-muted">incl. {formatNaira(o.deliveryKobo)} delivery</span>
          )}
        </span>
      ),
      sortValue: (o) => o.totalKobo,
      csv: (o) => o.totalKobo / 100,
      total: () => formatNaira(sums.totalKobo),
      totalCsv: () => sums.totalKobo / 100,
    },
    {
      id: "status",
      header: "Status",
      cell: (o) => <Badge tone={ORDER_TONE[o.status]}>{ORDER_STATUS_LABELS[o.status]}</Badge>,
      sortValue: (o) => ORDER_STATUSES.indexOf(o.status),
      csv: (o) => ORDER_STATUS_LABELS[o.status],
    },
  ];
  return (
    <DataTable
      label="Orders"
      rows={orders}
      columns={columns}
      getRowId={(o) => o.id}
      search={false}
      pageSize={Math.max(orders.length, 1)}
      csv={{ filename: "fowlex-orders" }}
      server={server}
      onRowClick={onOpen}
      rowLabel={(o) => `Open ${o.number}, ${o.customerName}`}
      filtered={!!(filters.status || filters.channel || filters.farm || filters.q)}
      filterCount={[filters.status, filters.channel, filters.farm].filter(Boolean).length}
      toolbar={
        <>
          <ListSearch label="Search orders" placeholder="Search by customer or number" />
          <FilterMenu
            label="Status"
            value={filters.status ?? ""}
            onChange={(v) => go({ status: v || undefined })}
            options={ORDER_STATUSES.map((x) => ({ value: x, label: ORDER_STATUS_LABELS[x] }))}
          />
          <FilterMenu
            label="Came in"
            value={filters.channel ?? ""}
            onChange={(v) => go({ channel: v || undefined })}
            options={CHANNELS.map((c) => ({ value: c, label: CHANNEL_LABELS[c] }))}
          />
          <FarmFilter value={filters.farm ?? ""} onChange={(v) => go({ farm: v || undefined })} />
        </>
      }
      empty={empty}
    />
  );
}

"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock, Phone, Plus, ShoppingBasket, Store, UserPlus, Users, Wallet } from "lucide-react";
import { toast } from "sonner";

import { CustomerFlow } from "./customer-flow";
import { PeriodPicker, type View, ViewTabs } from "@/components/analytics";
import { BarList, BreakdownBar, StackChart } from "@/components/charts";
import { EmptyState, Fab, FilterMenu, MetricCard, Panel } from "@/components/kit";
import { type Column, DataTable } from "@/components/tables/data-table";
import { ListPager, ListSearch, useListParams, useListSort } from "@/components/tables/list-params";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { delta } from "@/lib/analytics/change";
import { type PeriodRange, periodWords } from "@/lib/analytics/period";
import type { CustomerAnalytics, CustomerRow, CustomerSums } from "@/lib/customers/analytics";
import {
  CUSTOMER_SORTS,
  CUSTOMER_TYPE_LABELS,
  CUSTOMER_TYPES,
  type CustomerType,
  termsLine,
} from "@/lib/customers/rules";
import { formatRange } from "@/lib/dates";
import { formatNaira } from "@/lib/money";
import { AGING_LABELS } from "@/lib/statements/rules";
import type { Paged } from "@/lib/paging";
import { formatPhone } from "@/lib/suppliers/rules";
import { Figure } from "../../reports/_components/reports-board";
import { useAnalyticsView } from "@/components/analytics/use-analytics-view";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;
const day = (d: string) => formatRange({ from: d, to: d });
const n = (x: number) => x.toLocaleString("en-NG");

/**
 * Customers: first how they're buying (sales, buyers new and returning, the average order, how
 * fast they pay, who owes and how long, the top customers and kinds of customer), then every
 * customer in a table a page at a time, searched and filtered in the address (`?q=&status=&type=
 * &show=&page=`).
 */
export function CustomersBoard({
  data,
  list,
  period,
  view,
  query,
  defaultTermsDays,
  canWrite,
  seesMoney,
}: {
  data: CustomerAnalytics;
  /** The page of the list the address asks for. */
  /** A page of customers, with the totals row over every one the filters match. */
  list: Paged<CustomerRow> & { sums: CustomerSums };
  period: PeriodRange;
  view: View;
  query: Record<string, string | string[] | undefined>;
  defaultTermsDays: number;
  canWrite: boolean;
  seesMoney: boolean;
}) {
  // Without analytics in the plan, the list is the page.
  view = useAnalyticsView(view);
  const router = useRouter();
  const [adding, setAdding] = React.useState(false);
  const add = canWrite ? (
    <Button size="sm" onClick={() => setAdding(true)}>
      <Plus /> Add a customer
    </Button>
  ) : undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <ViewTabs view={view} listLabel="Customers" path="/customers" query={query} />
        </div>
        {canWrite && (
          <Button size="sm" className="hidden lg:inline-flex" onClick={() => setAdding(true)}>
            <Plus /> Add a customer
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker period={period} />
      </div>

      {data.customers === 0 ? (
        <Panel>
          <EmptyState
            icon={<Store />}
            title="No customers yet"
            description="Add the restaurants, lounges and hotels you sell to. Their contracts, orders and invoices then live on their page."
            action={add}
          />
        </Panel>
      ) : view === "analytics" ? (
        <Analytics data={data} seesMoney={seesMoney} />
      ) : (
        <CustomerTable list={list} periodLabel={periodWords(period)} />
      )}

      {canWrite && <Fab label="Add a customer" icon={<Plus />} onClick={() => setAdding(true)} />}
      {adding && (
        <CustomerFlow
          defaultTermsDays={defaultTermsDays}
          onClose={() => setAdding(false)}
          onSaved={(message, saved) => {
            setAdding(false);
            toast.success(message);
            // Kept on the phone with no signal: its page opens once it's sent.
            if (!saved.queued) router.push(`/customers/${saved.id}`);
          }}
        />
      )}
    </div>
  );
}

function Analytics({ data, seesMoney }: { data: CustomerAnalytics; seesMoney: boolean }) {
  const { totals: t, previous: was } = data;
  const vs = "vs the period before";
  const owing = data.owing;
  const byType = CUSTOMER_TYPES.map((type) => ({ label: CUSTOMER_TYPE_LABELS[type], value: data.byType[type] }));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Sales"
          icon={<ShoppingBasket />}
          value={<Figure kobo={t.boughtKobo} />}
          valueText={formatNaira(t.boughtKobo)}
          delta={delta(t.boughtKobo, was.boughtKobo)}
          comparedTo={vs}
          hint="Invoiced, before VAT"
          spark={data.months.map((m) => m.boughtKobo)}
          href="/invoices"
          action="Open invoices"
        />
        <MetricCard
          label="Customers buying"
          icon={<Users />}
          value={n(t.buying)}
          delta={delta(t.buying, was.buying)}
          comparedTo={vs}
          hint={`${n(t.newCustomers)} new`}
          spark={data.months.map((m) => m.newCustomers + m.returning)}
          href="/customers?view=list"
          action="Open the customer list"
        />
        <MetricCard
          label="Average order"
          icon={<UserPlus />}
          value={t.averageOrderKobo === null ? "–" : <Figure kobo={t.averageOrderKobo} />}
          valueText={t.averageOrderKobo === null ? "None yet" : formatNaira(t.averageOrderKobo)}
          delta={t.averageOrderKobo === null ? null : delta(t.averageOrderKobo, was.averageOrderKobo)}
          comparedTo={vs}
          hint={`${n(t.orders)} order${t.orders === 1 ? "" : "s"} delivered`}
          href="/sales"
          action="Open sales"
        />
        <MetricCard
          label="Days to pay"
          icon={<Clock />}
          value={t.daysToPay === null ? "–" : `${t.daysToPay} days`}
          delta={t.daysToPay === null ? null : delta(t.daysToPay, was.daysToPay)}
          invert
          comparedTo={vs}
          hint="From invoice to paid in full"
          href="/invoices"
          action="Open invoices"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Top customers" description="Who bought the most in the period, invoiced before VAT.">
          <BarList
            title="Top customers by sales"
            items={data.top.map((r) => ({ label: r.name, value: r.boughtKobo, href: `/customers/${r.id}` }))}
          />
        </Panel>
        <Panel
          title="New and returning"
          description="Customers invoiced each month: buying for the first time, or again."
        >
          <StackChart
            title="New and returning customers by month"
            unit="count"
            data={data.months.map((m) => ({ label: short(m.month), returning: m.returning, new: m.newCustomers }))}
            series={[
              { key: "returning", label: "Returning" },
              { key: "new", label: "New" },
            ]}
          />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {seesMoney && (
          <Panel
            title="Who owes, and how long"
            description={`${formatNaira(t.owesKobo)} unpaid, ${formatNaira(t.overdueKobo)} of it past due.`}
            flush
          >
            {owing.length ? (
              <ul className="divide-y divide-line">
                {owing.map((r) => (
                  <li key={r.id}>
                    <Link
                      href={`/customers/${r.id}`}
                      className="focus-ring flex items-center gap-3 px-5 py-3 hover:bg-surface-subtle"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-fg">{r.name}</span>
                        <span className="block text-xs text-fg-muted">
                          {r.overdueKobo ? `${formatNaira(r.overdueKobo)} past due` : "Not yet due"}
                          {r.daysToPay !== null && ` · pays in ${r.daysToPay} days`}
                        </span>
                      </span>
                      <span className="num font-semibold text-fg">{formatNaira(r.owesKobo)}</span>
                      <Badge tone={r.oldest === "0-30" ? "neutral" : r.oldest === "31-60" ? "warning" : "danger"}>
                        {AGING_LABELS[r.oldest]}
                      </Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={<Wallet />} title="No one owes" description="Every invoice is paid." />
            )}
          </Panel>
        )}
        <Panel title="Kinds of customer" description="Sales in the period by the kind of business.">
          <BreakdownBar title="Sales by kind of customer" parts={byType} />
        </Panel>
      </div>
    </div>
  );
}

const STATUS = [
  { value: "active", label: "Active" },
  { value: "archived", label: "Archived" },
] as const;
const OWING = [
  { value: "owes", label: "Owes money" },
  { value: "overdue", label: "Past due" },
  { value: "bought", label: "Bought this period" },
] as const;

function CustomerTable({
  list,
  periodLabel,
}: {
  list: Paged<CustomerRow> & { sums: CustomerSums };
  periodLabel: string;
}) {
  const router = useRouter();
  const { params, go, pending } = useListParams();
  // Name, kind and terms sort the whole list on the server; the figures are worked out, so don't.
  // Export CSV downloads every customer the filters, search and order match.
  const server = useListSort(CUSTOMER_SORTS, "/api/customers/csv");
  // Filtered and paged by the server, from the address: active customers unless asked otherwise.
  const pick = <T extends string>(name: string, values: readonly { value: T }[]) => {
    const v = params.get(name);
    return values.some((o) => o.value === v) ? (v as T) : "";
  };
  const type = pick<CustomerType>(
    "type",
    CUSTOMER_TYPES.map((t) => ({ value: t })),
  );
  const status = params.get("status") === "all" ? "" : pick("status", STATUS) || "active";
  const owing = pick("show", OWING);
  const filtered = !!(type || status !== "active" || owing || params.get("q"));
  const rows = list.rows;
  const columns: Column<CustomerRow>[] = [
    {
      id: "name",
      header: "Customer",
      cell: (r) => (
        <span className="block min-w-0">
          <span className="flex items-center gap-2">
            <span className="truncate font-semibold text-fg">{r.name}</span>
            {r.walkIn ? (
              <Badge tone="brand">Walk-in</Badge>
            ) : r.status === "archived" ? (
              <Badge>Archived</Badge>
            ) : r.isNew ? (
              <Badge tone="success">New</Badge>
            ) : r.hasLogin ? (
              <Badge tone="info">Portal</Badge>
            ) : null}
          </span>
          <span className="block truncate text-xs font-normal text-fg-muted">
            {CUSTOMER_TYPE_LABELS[r.type]}
            {r.contactName && ` · ${r.contactName}`}
          </span>
        </span>
      ),
      sortValue: (r) => r.name,
      csv: (r) => r.name,
    },
    {
      id: "type",
      header: "Kind",
      cell: (r) => CUSTOMER_TYPE_LABELS[r.type],
      sortValue: (r) => CUSTOMER_TYPE_LABELS[r.type],
      csv: (r) => CUSTOMER_TYPE_LABELS[r.type],
      defaultHidden: true,
    },
    {
      id: "phone",
      header: "Phone",
      cell: (r) =>
        r.phone ? (
          <a
            href={`tel:${r.phone}`}
            onClick={(e) => e.stopPropagation()}
            className="focus-ring inline-flex items-center gap-1.5 whitespace-nowrap rounded-md text-brand-fg hover:underline"
          >
            <Phone className="size-3.5" aria-hidden /> {formatPhone(r.phone)}
          </a>
        ) : (
          <span className="text-fg-subtle">–</span>
        ),
      csv: (r) => r.phone,
      hideBelow: "md",
    },
    {
      id: "terms",
      header: "Terms",
      cell: (r) => (
        <span className="whitespace-nowrap text-sm">
          {termsLine(r.termsDays)}
          {r.creditLimitKobo !== null && (
            <span className="block text-xs text-fg-muted">Up to {formatNaira(r.creditLimitKobo)}</span>
          )}
        </span>
      ),
      sortValue: (r) => r.termsDays,
      csv: (r) => r.termsDays,
      hideBelow: "lg",
      onPhone: false,
    },
    {
      id: "bought",
      header: "Bought",
      align: "right",
      className: "whitespace-nowrap",
      cell: (r) => (r.boughtKobo ? formatNaira(r.boughtKobo) : <span className="text-fg-subtle">–</span>),
      sortValue: (r) => r.boughtKobo,
      csv: (r) => r.boughtKobo / 100,
      total: () => formatNaira(list.sums.boughtKobo),
      totalCsv: () => list.sums.boughtKobo / 100,
    },
    {
      id: "orders",
      header: "Orders",
      align: "right",
      cell: (r) => (
        <span>
          {n(r.orders)}
          {r.birds > 0 && <span className="block text-xs text-fg-muted">{n(r.birds)} birds</span>}
        </span>
      ),
      sortValue: (r) => r.orders,
      csv: (r) => r.orders,
      total: () => n(list.sums.orders),
      totalCsv: () => list.sums.orders,
      hideBelow: "md",
    },
    {
      id: "average",
      header: "Average order",
      align: "right",
      className: "whitespace-nowrap",
      cell: (r) =>
        r.averageOrderKobo === null ? <span className="text-fg-subtle">–</span> : formatNaira(r.averageOrderKobo),
      sortValue: (r) => r.averageOrderKobo,
      csv: (r) => (r.averageOrderKobo === null ? null : r.averageOrderKobo / 100),
      hideBelow: "lg",
      defaultHidden: true,
      onPhone: false,
    },
    {
      id: "pays",
      header: "Days to pay",
      align: "right",
      cell: (r) => (r.daysToPay === null ? <span className="text-fg-subtle">–</span> : `${r.daysToPay} days`),
      sortValue: (r) => r.daysToPay,
      csv: (r) => r.daysToPay,
      hideBelow: "lg",
      onPhone: false,
    },
    {
      id: "owes",
      header: "Owes",
      align: "right",
      className: "whitespace-nowrap",
      cell: (r) =>
        r.owesKobo ? (
          <span>
            {formatNaira(r.owesKobo)}
            {r.overdueKobo > 0 && (
              <span className="block text-xs font-medium text-danger-fg">{formatNaira(r.overdueKobo)} past due</span>
            )}
          </span>
        ) : (
          <span className="text-fg-subtle">–</span>
        ),
      sortValue: (r) => r.owesKobo,
      csv: (r) => r.owesKobo / 100,
      total: () => formatNaira(list.sums.owesKobo),
      totalCsv: () => list.sums.owesKobo / 100,
    },
    {
      id: "last",
      header: "Last order",
      cell: (r) =>
        r.lastOrder ? (
          <span className="whitespace-nowrap">{day(r.lastOrder)}</span>
        ) : (
          <span className="text-fg-subtle">–</span>
        ),
      sortValue: (r) => r.lastOrder,
      csv: (r) => r.lastOrder,
      hideBelow: "md",
    },
  ];
  return (
    <div className={pending ? "space-y-3 opacity-60 transition-opacity" : "space-y-3"} aria-busy={pending}>
      <DataTable
        label="Customers"
        rows={rows}
        columns={columns}
        getRowId={(r) => r.id}
        search={false}
        pageSize={list.size}
        csv={{ filename: "fowlex-customers" }}
        server={server}
        onRowClick={(r) => router.push(`/customers/${r.id}`)}
        rowLabel={(r) => `Open ${r.name}`}
        filtered={filtered}
        filterCount={[type, status !== "active", owing].filter(Boolean).length}
        toolbar={
          <>
            <ListSearch label="Search customers" placeholder="Search by name, contact or phone" />
            <FilterMenu
              label="Kind"
              value={type}
              onChange={(v) => go({ type: v || undefined })}
              options={CUSTOMER_TYPES.map((t) => ({ value: t, label: CUSTOMER_TYPE_LABELS[t] }))}
            />
            <FilterMenu
              label="Status"
              value={status}
              onChange={(v) => go({ status: v === "active" ? undefined : v || "all" })}
              options={STATUS}
              anyLabel="All"
            />
            <FilterMenu
              label="Show"
              value={owing}
              onChange={(v) => go({ show: v || undefined })}
              options={OWING}
              anyLabel="Everyone"
            />
            <span className="hidden text-xs text-fg-muted xl:inline">Bought, orders and pay: {periodLabel}</span>
          </>
        }
        empty={<EmptyState title="No customers" description="Add the people you sell to." />}
      />
      <ListPager page={list.page} size={list.size} total={list.total} />
    </div>
  );
}

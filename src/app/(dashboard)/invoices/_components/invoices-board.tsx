"use client";

import * as React from "react";
import { WaitingRecords } from "@/components/offline/waiting-records";
import { invoicesOnPhone, paidOnPhone, sumsWithPaidOnPhone, withPaidOnPhone } from "@/lib/invoices/on-phone";
import { refreshWhenOnline, useOutbox } from "@/lib/offline/outbox";
import { useRouter } from "next/navigation";
import { AlarmClock, Banknote, Clock, Gauge, Plus, ReceiptText } from "lucide-react";
import { toast } from "sonner";

import { InvoiceSheet } from "./invoice-sheet";
import { InvoiceFlow } from "./invoice-flow";
import { PeriodPicker, type View, ViewTabs } from "@/components/analytics";
import { FarmFilter, farmNameOf } from "@/components/farm-choice";
import { BreakdownBar, TrendChart } from "@/components/charts";
import { EmptyState, Fab, FilterMenu, MetricCard, Panel } from "@/components/kit";
import { type Column, DataTable } from "@/components/tables/data-table";
import { ListPager, ListSearch, useListParams, useListSort } from "@/components/tables/list-params";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { daysBetween } from "@/lib/batches/rules";
import { delta, pointsDelta } from "@/lib/analytics/change";
import { type PeriodRange } from "@/lib/analytics/period";
import { formatRange } from "@/lib/dates";
import type { InvoiceAnalytics } from "@/lib/invoices/analytics";
import { INVOICE_SORTS, INVOICE_STATUS_LABELS, INVOICE_TONE, LATE_BANDS, LATE_LABELS } from "@/lib/invoices/rules";
import type { InvoiceShow, InvoiceSums, InvoiceView } from "@/lib/invoices/service";
import type { Paged } from "@/lib/paging";
import { cn } from "@/lib/utils";
import { useLater } from "@/lib/use-later";
import { formatNaira } from "@/lib/money";
import { useWorkspace } from "@/lib/workspace";
import { Figure } from "../../reports/_components/reports-board";
import { useAnalyticsView } from "@/components/analytics/use-analytics-view";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;
const day = (d: string) => formatRange({ from: d, to: d });
const n = (x: number) => x.toLocaleString("en-NG");
const live = (i: InvoiceView) => i.status !== "paid" && i.status !== "void";

/** A page of invoices, with the sums of every one that matches. */
export type InvoicePage = Paged<InvoiceView> & { sums: InvoiceSums };

/**
 * Invoices: first what's billed and collected (against the period before, how much of it is paid
 * and how fast, what's late and how late, who owes, and the transfer accounts), then every invoice
 * of the period, and every one still to be paid, in a table.
 */
export function InvoicesBoard({
  analytics,
  invoices,
  anyInvoices,
  filters,
  customers,
  vatRateBps,
  period,
  view,
  query,
  today,
  canWrite,
  canPay,
  simulated,
  start,
  openInvoice: opening = null,
}: {
  /** The analytics view (InvoicesAnalytics), its own part: it loads on its own. */
  analytics?: React.ReactNode;
  /** One page of the period's invoices and every one still to be paid, with the sums of all that match. */
  invoices: InvoicePage;
  /** Whether the business has any invoice at all. */
  anyInvoices: boolean;
  /** The list's filters, from the address. */
  filters: { show?: InvoiceShow; farm?: string; q?: string };
  customers: { id: string; name: string; email: string }[];
  vatRateBps: number | null;
  period: PeriodRange;
  view: View;
  query: Record<string, string | string[] | undefined>;
  today: string;
  canWrite: boolean;
  canPay: boolean;
  simulated: boolean;
  /** Open "New invoice" at once, for a customer and orders (from an order's "Make an invoice"). */
  start?: { customerId?: string; orderIds?: string[] };
  /**
   * Open this invoice (from an order's "See its invoice"), read on its own: on its way (17.7), so
   * the list never waits for it; its sheet opens when it lands.
   */
  openInvoice?: Promise<InvoiceView | null> | InvoiceView | null;
}) {
  // Without analytics in the plan, the list is the page.
  view = useAnalyticsView(view);
  const router = useRouter();
  const asked = useLater(opening, null);
  const [open, setOpen] = React.useState<InvoiceView | "new" | null>(start ? "new" : asked);
  // The invoice asked for in the address, once it lands: its sheet opens then.
  const [shown, setShown] = React.useState(asked);
  if (asked !== shown) {
    setShown(asked);
    if (asked && !start) setOpen(asked);
  }
  const add = canWrite ? (
    <Button size="sm" disabled={!customers.length} reason="Add a customer first." onClick={() => setOpen("new")}>
      <Plus /> New invoice
    </Button>
  ) : undefined;
  const done = (message: string) => {
    setOpen(null);
    toast.success(message);
    // With no signal, the page isn't fetched again (it would fail): what was saved is on the phone.
    refreshWhenOnline(router);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <ViewTabs view={view} listLabel="Invoices" path="/invoices" query={query} />
        </div>
        {add}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker period={period} />
      </div>

      {view !== "analytics" && <WaitingInvoices />}
      {view === "analytics" ? (
        (analytics ?? null)
      ) : (
        <InvoiceTable
          invoices={invoices}
          filters={filters}
          today={today}
          onOpen={setOpen}
          empty={
            <Panel>
              <EmptyState
                icon={<ReceiptText />}
                title={anyInvoices ? "No invoices in this period" : "No invoices yet"}
                description={
                  anyInvoices
                    ? "Choose a longer period to see more."
                    : "Once an order is delivered, bill it here: the invoice is numbered, worked out with VAT if it's on, and emailed as a PDF."
                }
                action={add}
              />
            </Panel>
          }
        />
      )}

      {canWrite && customers.length > 0 && <Fab label="New invoice" icon={<Plus />} onClick={() => setOpen("new")} />}
      {open === "new" ? (
        <InvoiceFlow
          customers={customers}
          customerId={start?.customerId}
          orderIds={start?.orderIds}
          vatRateBps={vatRateBps}
          today={today}
          onClose={() => {
            setOpen(null);
            if (start) router.replace("/invoices", { scroll: false });
          }}
          onSaved={(message) => {
            done(message);
            if (start) router.replace("/invoices", { scroll: false });
          }}
        />
      ) : (
        open && (
          <InvoiceSheet
            invoice={open}
            canWrite={canWrite}
            canPay={canPay}
            simulated={simulated}
            today={today}
            onClose={() => setOpen(null)}
            onSaved={done}
          />
        )
      )}
    </div>
  );
}

/** The analytics view: billed and collected, how fast it's paid, and who owes (`owing`, its own part). */
export function InvoicesAnalytics({ data: d, owing }: { data: InvoiceAnalytics; owing: React.ReactNode }) {
  const vs = "vs the period before";
  const c = d.collections;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Billed"
          icon={<ReceiptText />}
          value={<Figure kobo={d.billedKobo} />}
          valueText={formatNaira(d.billedKobo)}
          delta={delta(d.billedKobo, d.previous.billedKobo)}
          comparedTo={vs}
          hint={`${n(d.billed)} invoice${d.billed === 1 ? "" : "s"} sent`}
          spark={d.months.map((m) => m.billedKobo)}
          href="/invoices?view=list"
          action="Open the invoice list"
        />
        <MetricCard
          label="Collected"
          icon={<Banknote />}
          value={<Figure kobo={d.collectedKobo} />}
          valueText={formatNaira(d.collectedKobo)}
          delta={delta(d.collectedKobo, d.previous.collectedKobo)}
          comparedTo={vs}
          hint="Payments recorded"
          spark={d.months.map((m) => m.collectedKobo)}
          href="/invoices?view=list"
          action="Open the invoice list"
        />
        <MetricCard
          label="Collection rate"
          icon={<Gauge />}
          value={d.collectionRate === null ? "–" : `${d.collectionRate}%`}
          delta={pointsDelta(d.collectionRate, d.previous.collectionRate)}
          comparedTo={vs}
          hint="Of what was billed, paid so far"
          href="/invoices?view=list"
          action="Open the invoice list"
        />
        <MetricCard
          label="Days to pay"
          icon={<Clock />}
          value={d.daysToPay === null ? "–" : `${d.daysToPay} days`}
          delta={d.daysToPay === null ? null : delta(d.daysToPay, d.previous.daysToPay)}
          invert
          comparedTo={vs}
          hint="From invoice to paid in full"
          href="/invoices?view=list"
          action="Open the invoice list"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Billed and collected" description="Invoices sent each month, and payments recorded.">
          <TrendChart
            title="Billed and collected by month"
            data={d.months.map((m) => ({ label: short(m.month), billed: m.billedKobo, collected: m.collectedKobo }))}
            series={[
              { key: "billed", label: "Billed" },
              { key: "collected", label: "Collected" },
            ]}
          />
        </Panel>
        <Panel
          title="Overdue"
          description={
            d.overdue
              ? `${formatNaira(d.overdueKobo)} on ${n(d.overdue)} invoice${d.overdue === 1 ? "" : "s"} past due, of ${formatNaira(d.owedKobo)} owed.`
              : `Nothing past due. ${formatNaira(d.owedKobo)} owed, not yet due.`
          }
        >
          <BreakdownBar
            title="Overdue by how late"
            parts={LATE_BANDS.map((b) => ({ label: LATE_LABELS[b], value: d.late[b] }))}
          />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {owing}
        <Panel
          title="Transfer accounts"
          description="Accounts and checkouts made for customers to pay into, in the period."
        >
          <dl className="grid grid-cols-3 gap-4 text-sm">
            {(
              [
                ["paid", "Paid", "text-success-fg"],
                ["waiting", "Waiting", "text-warning-fg"],
                ["expired", "Expired", "text-fg-muted"],
              ] as const
            ).map(([key, label, tone]) => (
              <div key={key}>
                <dt className="text-xs font-semibold text-fg-muted">{label}</dt>
                <dd className={`num text-2xl font-bold ${tone}`}>{n(c[key].count)}</dd>
                <dd className="num text-xs text-fg-subtle">{formatNaira(c[key].kobo)}</dd>
              </div>
            ))}
          </dl>
          {c.waiting.count > 0 && (
            <p className="mt-4 flex items-center gap-2 text-sm text-fg-muted">
              <AlarmClock className="size-4 text-warning-fg" aria-hidden />
              {formatNaira(c.waiting.kobo)} is waiting to come in on transfer accounts.
            </p>
          )}
        </Panel>
      </div>
    </div>
  );
}

const SHOW = [
  { value: "unpaid", label: "To be paid" },
  { value: "overdue", label: "Overdue" },
  { value: "paid", label: "Paid" },
  { value: "draft", label: "Draft" },
  { value: "void", label: "Void" },
] as const;

/**
 * A page of invoices from the server: its filters (what to show, the farm, the search) and the page
 * are in the address, and the totals row is every invoice that matches, not just the page's.
 */
export function InvoiceTable({
  invoices,
  filters,
  today,
  onOpen,
  empty,
}: {
  invoices: InvoicePage;
  filters: { show?: InvoiceShow; farm?: string; q?: string };
  today: string;
  onOpen: (i: InvoiceView) => void;
  empty: React.ReactNode;
}) {
  const { go, pending } = useListParams();
  // Headers sort every invoice that matches, on the server; Export CSV is every one of them too.
  const server = useListSort(INVOICE_SORTS, "/api/invoices/csv");
  // With more than one farm, each invoice says whose birds it bills (its orders' batch lines' farms).
  const { farms } = useWorkspace();
  // Payments recorded on this phone count at once, until they send and the server's figures come back.
  const { queued } = useOutbox();
  const rows = React.useMemo(() => withPaidOnPhone(invoices.rows, paidOnPhone(queued)), [invoices.rows, queued]);
  const sums = sumsWithPaidOnPhone(invoices.sums, rows);
  const farmsOf = (i: InvoiceView) =>
    (i.farmIds ?? [])
      .map((id) => farmNameOf(farms, id))
      .filter(Boolean)
      .join(", ");
  const columns: Column<InvoiceView & { onPhone: number }>[] = [
    {
      id: "customer",
      header: "Invoice",
      cell: (i) => (
        <span className="block min-w-0">
          <span className="block truncate font-semibold text-fg">{i.customerName}</span>
          <span className="block truncate text-xs font-normal text-fg-muted">{i.number}</span>
        </span>
      ),
      sortValue: (i) => i.customerName,
      csv: (i) => i.customerName,
    },
    {
      id: "number",
      header: "Number",
      cell: (i) => <span className="whitespace-nowrap font-mono text-xs">{i.number}</span>,
      sortValue: (i) => i.number,
      csv: (i) => i.number,
      defaultHidden: true,
      onPhone: false,
    },
    {
      id: "issued",
      header: "Issued",
      cell: (i) => <span className="whitespace-nowrap">{day(i.issueDate)}</span>,
      sortValue: (i) => i.issueDate,
      csv: (i) => i.issueDate,
      hideBelow: "md",
    },
    {
      id: "due",
      header: "Due",
      cell: (i) => {
        const late = i.status === "overdue" ? daysBetween(i.dueDate, today) : 0;
        return (
          <span className="whitespace-nowrap">
            {day(i.dueDate)}
            {late > 0 && <span className="block text-xs font-medium text-danger-fg">{n(late)} days late</span>}
          </span>
        );
      },
      sortValue: (i) => i.dueDate,
      csv: (i) => i.dueDate,
    },
    ...(farms.length > 1
      ? [
          {
            id: "farm",
            header: "Farm",
            cell: (i: InvoiceView) =>
              farmsOf(i) ? <span className="text-xs">{farmsOf(i)}</span> : <span className="text-fg-subtle">–</span>,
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
      cell: (i) => formatNaira(i.totalKobo),
      sortValue: (i) => i.totalKobo,
      csv: (i) => i.totalKobo / 100,
      total: () => formatNaira(sums.totalKobo),
      totalCsv: () => sums.totalKobo / 100,
      hideBelow: "md",
    },
    {
      id: "paid",
      header: "Paid",
      align: "right",
      className: "whitespace-nowrap",
      cell: (i) => (i.paidKobo ? formatNaira(i.paidKobo) : <span className="text-fg-subtle">–</span>),
      sortValue: (i) => i.paidKobo,
      csv: (i) => i.paidKobo / 100,
      total: () => formatNaira(sums.paidKobo),
      totalCsv: () => sums.paidKobo / 100,
      hideBelow: "lg",
      onPhone: false,
    },
    {
      id: "balance",
      header: "To pay",
      align: "right",
      className: "whitespace-nowrap",
      cell: (i) => (live(i) && i.balanceKobo ? formatNaira(i.balanceKobo) : <span className="text-fg-subtle">–</span>),
      sortValue: (i) => (live(i) ? i.balanceKobo : 0),
      csv: (i) => (live(i) ? i.balanceKobo / 100 : 0),
      total: () => formatNaira(sums.balanceKobo),
      totalCsv: () => sums.balanceKobo / 100,
    },
    {
      id: "status",
      header: "Status",
      cell: (i) =>
        i.onPhone ? (
          <Badge tone="warning">{i.balanceKobo ? "Part paid" : "Paid"} · On this phone</Badge>
        ) : (
          <Badge tone={INVOICE_TONE[i.status]}>{INVOICE_STATUS_LABELS[i.status]}</Badge>
        ),
      sortValue: (i) => INVOICE_STATUS_LABELS[i.status],
      csv: (i) => INVOICE_STATUS_LABELS[i.status],
    },
  ];
  const filterCount = [filters.show, filters.farm].filter(Boolean).length;
  return (
    <div className={cn("space-y-3", pending && "opacity-60 transition-opacity")} aria-busy={pending}>
      <DataTable
        label="Invoices"
        rows={rows}
        columns={columns}
        getRowId={(i) => i.id}
        search={false}
        pageSize={invoices.size}
        csv={{ filename: "fowlex-invoices" }}
        server={server}
        onRowClick={onOpen}
        rowLabel={(i) => `Open ${i.number}, ${i.customerName}`}
        filtered={filterCount > 0 || !!filters.q}
        filterCount={filterCount}
        toolbar={
          <>
            <ListSearch label="Search invoices" placeholder="Search by customer or number" />
            <FilterMenu
              label="Show"
              value={filters.show ?? ""}
              onChange={(show) => go({ show: show || undefined })}
              options={SHOW}
              anyLabel="All"
            />
            <FarmFilter value={filters.farm ?? ""} onChange={(farm) => go({ farm: farm || undefined })} />
          </>
        }
        empty={empty}
      />
      <ListPager page={invoices.page} size={invoices.size} total={invoices.total} />
    </div>
  );
}

/** Invoices made on this phone, waiting to send: their number, email and payments come when they do. */
function WaitingInvoices() {
  const { queued } = useOutbox();
  const mine = invoicesOnPhone(queued);
  return (
    <WaitingRecords
      url="/api/invoices"
      noun="Invoice"
      behind={(id) => {
        const one = mine.find((i) => i.id === id);
        return [
          one?.emailed ? "It will be emailed when you're online, once it has its number." : "",
          one?.paid ? `${one.paid === 1 ? "A payment waits" : `${one.paid} payments wait`} behind it.` : "",
        ].filter(Boolean);
      }}
    />
  );
}

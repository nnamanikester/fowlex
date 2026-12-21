"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Banknote, Landmark, Phone, Plus, ReceiptText, Truck, Wallet } from "lucide-react";
import { toast } from "sonner";

import { SupplierSheet } from "./supplier-sheet";
import { PeriodPicker, type View, ViewTabs } from "@/components/analytics";
import { BarList, StackChart } from "@/components/charts";
import { EmptyState, Fab, FilterMenu, MetricCard, Panel } from "@/components/kit";
import { type Column, DataTable } from "@/components/tables/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { delta } from "@/lib/analytics/change";
import { type PeriodRange } from "@/lib/analytics/period";
import { formatRange } from "@/lib/dates";
import { formatNaira } from "@/lib/money";
import { UrlPager } from "@/components/tables/url-pager";
import { UrlSearch, useUrlFilters } from "@/components/tables/url-search";
import type { SupplierAnalytics, SupplierListFilters, SupplierListPage, SupplierRow } from "@/lib/suppliers/analytics";
import { formatPhone, maskAccount, SUPPLIES, SUPPLY_LABELS, type Supply } from "@/lib/suppliers/rules";
import { Figure } from "../../reports/_components/reports-board";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;
const day = (d: string) => formatRange({ from: d, to: d });
const n = (x: number) => x.toLocaleString("en-NG");
/** "today", "yesterday" or "12 days ago". */
const ago = (days: number) => (days === 0 ? "today" : days === 1 ? "yesterday" : `${n(days)} days ago`);
const PAYOUT_LABELS: Record<string, { label: string; tone: "success" | "warning" | "danger" | "neutral" }> = {
  success: { label: "Paid", tone: "success" },
  pending: { label: "On its way", tone: "warning" },
  otp: { label: "Needs the OTP", tone: "warning" },
  failed: { label: "Failed", tone: "danger" },
  reversed: { label: "Returned", tone: "danger" },
};

/**
 * Suppliers: first what the farm buys and owes (spend and purchases, what's owed and how old,
 * what was paid, spend by supplier month by month, prices per item and payouts), then every
 * supplier in a table to search, filter, sort and export. `money` is false for roles that can't see
 * spending: they get the list of suppliers alone.
 */
export function SuppliersBoard({
  analytics,
  list,
  count,
  filters,
  period,
  view,
  query,
  canWrite,
  money,
}: {
  /** The analysis, when it's the view shown; the page of the list, when that is. */
  analytics: SupplierAnalytics | null;
  list: SupplierListPage | null;
  /** Suppliers on file, archived ones too. */
  count: number;
  filters: SupplierListFilters;
  period: PeriodRange;
  view: View;
  query: Record<string, string | string[] | undefined>;
  canWrite: boolean;
  money: boolean;
}) {
  const router = useRouter();
  const [adding, setAdding] = React.useState(false);
  const add = canWrite ? (
    <Button size="sm" onClick={() => setAdding(true)}>
      <Plus /> Add a supplier
    </Button>
  ) : undefined;
  const shownView = money ? view : "list";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          {money && <ViewTabs view={view} listLabel="Suppliers" path="/suppliers" query={query} />}
        </div>
        {canWrite && <span className="hidden lg:block">{add}</span>}
      </div>
      {money && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PeriodPicker period={period} />
        </div>
      )}

      {count === 0 ? (
        <Panel>
          <EmptyState
            icon={<Truck />}
            title="No suppliers yet"
            description="Add the hatcheries, feed mills and vets you buy from: then purchases, what you owe and payouts live on their page."
            action={add}
          />
        </Panel>
      ) : shownView === "analytics" ? (
        analytics && <Analytics data={analytics} />
      ) : (
        list && <SupplierTable list={list} filters={filters} money={money} />
      )}

      {canWrite && <Fab label="Add supplier" icon={<Plus />} onClick={() => setAdding(true)} />}
      {adding && (
        <SupplierSheet
          supplier={null}
          onClose={() => setAdding(false)}
          onSaved={(message) => {
            setAdding(false);
            toast.success(message);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function Analytics({ data }: { data: SupplierAnalytics }) {
  const vs = "vs the period before";
  const owing = data.owing;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Spent"
          icon={<ReceiptText />}
          value={<Figure kobo={data.spentKobo} />}
          valueText={formatNaira(data.spentKobo)}
          delta={delta(data.spentKobo, data.previousSpentKobo)}
          invert
          comparedTo={vs}
          hint={`${n(data.purchases)} purchase${data.purchases === 1 ? "" : "s"}`}
          spark={data.months.map((m) => data.series.reduce((s, x) => s + (m[x.key] ?? 0), 0))}
          href="/expenses"
          action="Open expenses"
        />
        <MetricCard
          label="Owed to suppliers"
          icon={<Wallet />}
          value={<Figure kobo={data.owedKobo} />}
          valueText={formatNaira(data.owedKobo)}
          hint={data.sendingKobo ? `${formatNaira(data.sendingKobo)} on its way` : "Unpaid purchases"}
          href="/suppliers?view=list"
          action="Open the supplier list"
        />
        <MetricCard
          label="Paid to suppliers"
          icon={<Banknote />}
          value={<Figure kobo={data.paidKobo} />}
          valueText={formatNaira(data.paidKobo)}
          delta={delta(data.paidKobo, data.previousPaidKobo)}
          comparedTo={vs}
          hint="By the day it was paid"
          href="/expenses"
          action="Open expenses"
        />
        <MetricCard
          label="Suppliers used"
          icon={<Truck />}
          value={n(data.used)}
          hint={`Of ${n(data.onList)} on the list`}
          href="/suppliers?view=list"
          action="Open the supplier list"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Spend by supplier" description="What each supplier was paid for, month by month.">
          {data.series.length ? (
            <StackChart
              title="Spend by supplier, by month"
              data={data.months.map((m) => ({ ...m, label: short(m.month) }))}
              series={data.series}
            />
          ) : (
            <EmptyState title="Nothing bought" description="Purchases from suppliers show here." />
          )}
        </Panel>
        <Panel title="Biggest suppliers" description="What the farm bought from each in the period.">
          <BarList
            title="Spend by supplier"
            items={data.biggest.map((r) => ({ label: r.name, value: r.spentKobo, href: `/suppliers/${r.id}` }))}
          />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="What you owe, and how long"
          description={`${formatNaira(data.owedKobo)} unpaid, oldest first.`}
          flush
        >
          {owing.length ? (
            <ul className="divide-y divide-line">
              {owing.map((r) => (
                <li key={r.id} className="flex items-center gap-3 px-5 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-fg">{r.name}</span>
                    <span className="block text-xs text-fg-muted">
                      {r.oldestDays !== null ? `Oldest bill ${ago(r.oldestDays)}` : "Paid, money on its way"}
                      {r.sendingKobo > 0 && ` · ${formatNaira(r.sendingKobo)} on its way`}
                    </span>
                  </span>
                  <span className="num font-semibold text-fg">{formatNaira(r.owedKobo)}</span>
                  {!r.payable && r.owedKobo > 0 && <Badge tone="warning">No bank</Badge>}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={<Wallet />} title="Nothing owed" description="Every purchase is paid." />
          )}
        </Panel>
        <Panel title="Prices" description="What each item costs now, against what it cost before the period." flush>
          {data.prices.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Prices by item</caption>
                <thead className="bg-surface-subtle text-xs font-semibold text-fg-muted">
                  <tr>
                    <th className="px-5 py-2.5 text-left">Item</th>
                    <th className="px-3 py-2.5 text-right">Now</th>
                    <th className="px-3 py-2.5 text-right">Before</th>
                    <th className="px-5 py-2.5 text-right">Change</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.prices.slice(0, 8).map((p) => (
                    <tr key={p.itemId}>
                      <th scope="row" className="px-5 py-2.5 text-left font-medium text-fg">
                        {p.name}
                        <span className="block text-xs font-normal text-fg-muted">
                          A {p.unit}, {day(p.latestOn)}
                          {p.supplierName && `, ${p.supplierName}`}
                        </span>
                      </th>
                      <td className="num px-3 py-2.5 text-right">{formatNaira(p.latestKobo)}</td>
                      <td className="num px-3 py-2.5 text-right text-fg-muted">
                        {p.previousKobo === null ? "–" : formatNaira(p.previousKobo)}
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        {p.changePct === null ? (
                          <span className="text-fg-subtle">–</span>
                        ) : (
                          <Badge tone={p.changePct > 0 ? "danger" : p.changePct < 0 ? "success" : "neutral"}>
                            {p.changePct > 0 ? "+" : ""}
                            {p.changePct}%
                          </Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              title="No stock bought yet"
              description="Buying feed and drugs on a purchase records their price."
            />
          )}
        </Panel>
      </div>

      <Panel title="Payouts" description="The latest money sent to suppliers through Paystack." flush>
        {data.payouts.length ? (
          <ul className="divide-y divide-line">
            {data.payouts.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-5 py-3">
                <Landmark className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-fg">{p.supplierName}</span>
                  <span className="block text-xs text-fg-muted">{day(p.on)}</span>
                </span>
                <span className="num font-semibold text-fg">{formatNaira(p.amountKobo)}</span>
                <Badge tone={PAYOUT_LABELS[p.status]?.tone ?? "neutral"}>
                  {PAYOUT_LABELS[p.status]?.label ?? p.status}
                </Badge>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title="No payouts yet"
            description="Pay a supplier from their unpaid purchase, and it shows here."
          />
        )}
      </Panel>
    </div>
  );
}

const STATUS = [
  { value: "active", label: "Active" },
  { value: "archived", label: "Archived" },
] as const;
const SHOW = [
  { value: "owed", label: "Owed money" },
  { value: "bought", label: "Bought from this period" },
  { value: "nobank", label: "No bank account" },
] as const;

/**
 * The supplier list, a page at a time from the server: owed most first when money shows, A to Z
 * without. The search and filters live in the address, so the server pages what they keep, and the
 * totals row is the whole filtered list's.
 */
function SupplierTable({
  list,
  filters,
  money,
}: {
  list: SupplierListPage;
  filters: SupplierListFilters;
  money: boolean;
}) {
  const router = useRouter();
  const set = useUrlFilters();
  const rows = list.rows;
  const supply = (filters.supply ?? "") as Supply | "";
  const status = filters.status === "all" ? "" : (filters.status ?? "active");
  const show = filters.show ?? "";
  const filtering = !!(filters.q || supply || status !== "active" || show);
  const columns: Column<SupplierRow>[] = [
    {
      id: "name",
      header: "Supplier",
      cell: (r) => (
        <span className="block min-w-0">
          <span className="flex items-center gap-2">
            <span className="truncate font-semibold text-fg">{r.name}</span>
            {r.archived && <Badge>Archived</Badge>}
          </span>
          <span className="block truncate text-xs font-normal text-fg-muted">
            {r.supplies.map((x) => SUPPLY_LABELS[x]).join(", ") || "Anything"}
            {r.contactName && ` · ${r.contactName}`}
          </span>
        </span>
      ),
      sortValue: (r) => r.name,
      csv: (r) => r.name,
    },
    {
      id: "supplies",
      header: "Supplies",
      cell: (r) => r.supplies.map((x) => SUPPLY_LABELS[x]).join(", "),
      csv: (r) => r.supplies.map((x) => SUPPLY_LABELS[x]).join(", "),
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
      id: "bank",
      header: "Paystack",
      cell: (r) =>
        r.bank ? (
          <span className="block">
            {r.bank.payable ? <Badge tone="success">Can pay</Badge> : <Badge tone="warning">Check account</Badge>}
            <span className="mt-1 block whitespace-nowrap text-xs text-fg-muted">
              {r.bank.bankName} {maskAccount(r.bank.accountNumber)}
            </span>
          </span>
        ) : (
          <span className="text-xs text-fg-subtle">No bank</span>
        ),
      sortValue: (r) => (r.bank?.payable ? 0 : r.bank ? 1 : 2),
      csv: (r) => (r.bank?.payable ? "Can pay" : r.bank ? "Check account" : "No bank"),
      hideBelow: "lg",
    },
    ...(money
      ? ([
          {
            id: "spent",
            header: "Spent",
            align: "right",
            className: "whitespace-nowrap",
            cell: (r) => (r.spentKobo ? formatNaira(r.spentKobo) : <span className="text-fg-subtle">–</span>),
            sortValue: (r) => r.spentKobo,
            csv: (r) => r.spentKobo / 100,
            total: () => formatNaira(list.sums.spentKobo),
            totalCsv: () => list.sums.spentKobo / 100,
          },
          {
            id: "purchases",
            header: "Purchases",
            align: "right",
            cell: (r) => n(r.purchases),
            sortValue: (r) => r.purchases,
            csv: (r) => r.purchases,
            total: () => n(list.sums.purchases),
            totalCsv: () => list.sums.purchases,
            hideBelow: "md",
          },
          {
            id: "owed",
            header: "Owed",
            align: "right",
            className: "whitespace-nowrap",
            cell: (r) =>
              r.owedKobo + r.sendingKobo ? (
                <span>
                  {formatNaira(r.owedKobo)}
                  <span className="block text-xs text-fg-muted">
                    {r.oldestDays !== null && `oldest ${ago(r.oldestDays)}`}
                    {r.sendingKobo > 0 &&
                      `${r.oldestDays !== null ? ", " : ""}${formatNaira(r.sendingKobo)} on its way`}
                  </span>
                </span>
              ) : (
                <span className="text-fg-subtle">–</span>
              ),
            sortValue: (r) => r.owedKobo,
            csv: (r) => r.owedKobo / 100,
            total: () => formatNaira(list.sums.owedKobo),
            totalCsv: () => list.sums.owedKobo / 100,
          },
          {
            id: "last",
            header: "Last purchase",
            cell: (r) =>
              r.lastPurchase ? (
                <span className="whitespace-nowrap">{day(r.lastPurchase)}</span>
              ) : (
                <span className="text-fg-subtle">–</span>
              ),
            sortValue: (r) => r.lastPurchase,
            csv: (r) => r.lastPurchase,
            hideBelow: "md",
          },
        ] satisfies Column<SupplierRow>[])
      : []),
  ];
  return (
    <div className="space-y-3">
      <DataTable
        label="Suppliers"
        rows={rows}
        columns={columns}
        getRowId={(r) => r.id}
        search={false}
        pageSize={list.size}
        csv={{ filename: "fowlex-suppliers" }}
        onRowClick={(r) => router.push(`/suppliers/${r.id}`)}
        rowLabel={(r) => `Open ${r.name}`}
        filtered={filtering}
        filterCount={[supply, status !== "active", show].filter(Boolean).length}
        toolbar={
          <>
            <UrlSearch
              value={filters.q ?? ""}
              label="Search suppliers"
              placeholder="Search by name, contact or what they supply"
            />
            <FilterMenu
              label="Supplies"
              value={supply}
              onChange={(v) => set({ supply: v })}
              options={SUPPLIES.map((x) => ({ value: x, label: SUPPLY_LABELS[x] }))}
            />
            <FilterMenu
              label="Status"
              value={status}
              onChange={(v) => set({ status: v === "active" ? null : v || "all" })}
              options={STATUS}
              anyLabel="All"
            />
            {money && (
              <FilterMenu
                label="Show"
                value={show}
                onChange={(v) => set({ show: v })}
                options={SHOW}
                anyLabel="Everyone"
              />
            )}
          </>
        }
      />
      <UrlPager page={list.page} size={list.size} total={list.total} />
    </div>
  );
}

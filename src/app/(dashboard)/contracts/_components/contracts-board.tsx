"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarClock, ChevronRight, FileSignature, Gauge, Plus, Truck } from "lucide-react";
import { toast } from "sonner";

import { ContractSheet, STATUS_TONE } from "./contract-sheet";
import { PeriodPicker, type View, ViewTabs } from "@/components/analytics";
import { BarList, TrendChart } from "@/components/charts";
import { EmptyState, FilterMenu, MetricCard, Panel } from "@/components/kit";
import { type Column, DataTable } from "@/components/tables/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { delta } from "@/lib/analytics/change";
import { type PeriodRange } from "@/lib/analytics/period";
import { UrlPager } from "@/components/tables/url-pager";
import { UrlSearch, useUrlFilters } from "@/components/tables/url-search";
import type { ContractAnalytics, ContractListFilters, ContractRow } from "@/lib/contracts/analytics";
import type { Paged } from "@/lib/paging";
import { type ContractStatus, PER_UNIT, RENEWAL_DAYS, STATUS_LABELS } from "@/lib/contracts/rules";
import type { TemplateView } from "@/lib/contracts/service";
import { formatRange } from "@/lib/dates";
import { formatNaira } from "@/lib/money";
import { useAnalyticsView } from "@/components/analytics/use-analytics-view";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;
const day = (d: string) => formatRange({ from: d, to: d });
const n = (x: number) => x.toLocaleString("en-NG");

/** Who is short: the farm, the customer, or both; null when both are keeping to it. */
function shortfall(r: ContractRow) {
  const f = r.fulfilment;
  if (!f) return null;
  const farm = f.farm.state === "behind";
  const customer = f.customer.state === "behind";
  return farm && customer ? "Both behind" : farm ? f.farm.headline : customer ? f.customer.headline : null;
}

/**
 * Contracts: first how they're being kept (running contracts, delivered against promised, those
 * at risk and due for renewal, promised and delivered by month), then every contract in a table.
 */
export function ContractsBoard({
  analytics,
  list,
  count,
  filters,
  period,
  view,
  query,
  customers,
  templates,
  today,
  canWrite,
}: {
  /** The analysis, when it's the view shown; the page of the list, when that is. */
  analytics: ContractAnalytics | null;
  list: Paged<ContractRow> | null;
  /** Contracts the business has, drafts and ended ones too. */
  count: number;
  filters: ContractListFilters;
  period: PeriodRange;
  view: View;
  query: Record<string, string | string[] | undefined>;
  customers: { id: string; name: string; termsDays: number }[];
  templates: TemplateView[];
  today: string;
  canWrite: boolean;
}) {
  // Without analytics in the plan, the list is the page.
  view = useAnalyticsView(view);
  const router = useRouter();
  const [writing, setWriting] = React.useState(false);
  const write = canWrite ? (
    <Button size="sm" onClick={() => setWriting(true)} disabled={!customers.length} reason="Add a customer first.">
      <Plus /> Write a contract
    </Button>
  ) : undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <ViewTabs view={view} listLabel="Contracts" path="/contracts" query={query} />
        </div>
        {write}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker period={period} />
      </div>

      {count === 0 ? (
        <Panel>
          <EmptyState
            icon={<FileSignature />}
            title="No contracts yet"
            description="Write down what you agreed: the price per kg or per bird, how many birds and how often. While it runs, the customer's orders use its price."
            action={write}
          />
        </Panel>
      ) : view === "analytics" ? (
        analytics && <Analytics data={analytics} />
      ) : (
        list && <ContractTable list={list} filters={filters} />
      )}

      {writing && (
        <ContractSheet
          contract={null}
          customers={customers}
          templates={templates}
          today={today}
          canWrite={canWrite}
          onClose={() => setWriting(false)}
          onSaved={(message) => {
            setWriting(false);
            toast.success(message);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function Analytics({ data }: { data: ContractAnalytics }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Running contracts"
          icon={<FileSignature />}
          value={n(data.active)}
          hint={`${n(data.renewals.length)} ending within ${RENEWAL_DAYS} days`}
          href="/contracts?view=list"
          action="Open the contract list"
        />
        <MetricCard
          label="Delivery rate"
          icon={<Gauge />}
          value={data.rate === null ? "–" : `${data.rate}%`}
          hint={`${n(data.deliveredToDate)} of ${n(data.promisedToDate)} birds to date`}
          href="/contracts?view=list"
          action="Open the contract list"
        />
        <MetricCard
          label="At risk"
          icon={<AlertTriangle />}
          value={n(data.atRisk.length)}
          hint={data.atRisk.length ? "A side falling short" : "Every side keeping to it"}
          href="/contracts?view=list"
          action="Open the contract list"
        />
        <MetricCard
          label="Birds delivered"
          icon={<Truck />}
          value={n(data.delivered)}
          delta={delta(data.delivered, data.previousDelivered)}
          comparedTo="vs the period before"
          spark={data.months.map((m) => m.delivered)}
          href="/sales"
          action="Open sales"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Promised and delivered"
          description="Birds the running contracts promised each month, and birds delivered on them."
        >
          <TrendChart
            title="Birds promised and delivered under contracts, by month"
            unit="count"
            data={data.months.map((m) => ({ label: short(m.month), promised: m.promised, delivered: m.delivered }))}
            series={[
              { key: "promised", label: "Promised" },
              { key: "delivered", label: "Delivered" },
            ]}
          />
        </Panel>
        <Panel title="Value delivered" description="Each contract's deliveries so far, at its price.">
          <BarList
            title="Value delivered by contract"
            items={data.valued.map((r) => ({
              label: `${r.customerName} (${r.number})`,
              value: r.fulfilment!.valueDeliveredKobo,
              href: `/contracts/${r.id}`,
            }))}
          />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="At risk"
          description="Running contracts where a side is falling short, as each contract's page says."
          flush
        >
          {data.atRisk.length ? (
            <ContractLinks rows={data.atRisk} detail={(r) => shortfall(r) ?? ""} tone="danger" />
          ) : (
            <EmptyState title="Nothing at risk" description="Both sides are keeping to every running contract." />
          )}
        </Panel>
        <Panel title="Due for renewal" description={`Running contracts ending within ${RENEWAL_DAYS} days.`} flush>
          {data.renewals.length ? (
            <ContractLinks
              rows={data.renewals}
              detail={(r) =>
                r.endsIn === 0 ? "Ends today" : `Ends ${day(r.terminatedOn ?? r.endDate)}, in ${r.endsIn} days`
              }
              tone="warning"
              icon={<CalendarClock className="size-4" aria-hidden />}
            />
          ) : (
            <EmptyState
              title="None ending soon"
              description={`No running contract ends in the next ${RENEWAL_DAYS} days.`}
            />
          )}
        </Panel>
      </div>
    </div>
  );
}

function ContractLinks({
  rows,
  detail,
  tone,
  icon,
}: {
  rows: ContractRow[];
  detail: (r: ContractRow) => string;
  tone: "danger" | "warning";
  icon?: React.ReactNode;
}) {
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => (
        <li key={r.id}>
          <Link
            href={`/contracts/${r.id}`}
            className="focus-ring flex items-center gap-3 px-5 py-3 hover:bg-surface-subtle"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold text-fg">{r.customerName}</span>
              <span className="block truncate text-xs text-fg-muted">
                {r.number} · {detail(r)}
              </span>
            </span>
            {r.fulfilment?.rate !== null && r.fulfilment?.rate !== undefined && (
              <Badge tone={tone}>
                {icon}
                {r.fulfilment.rate}% delivered
              </Badge>
            )}
            <ChevronRight className="size-4 text-fg-subtle" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}

const HEALTH = [
  { value: "risk", label: "At risk" },
  { value: "keeping", label: "Keeping to it" },
  { value: "ending", label: `Ending within ${RENEWAL_DAYS} days` },
] as const;
const STATUSES: { value: ContractStatus; label: string }[] = (
  ["active", "draft", "expired", "terminated"] as const
).map((s) => ({ value: s, label: STATUS_LABELS[s] }));

/**
 * Every contract, a page at a time from the server: those at risk first, then newest start first.
 * The search and filters live in the address, so the server pages what they keep.
 */
function ContractTable({ list, filters }: { list: Paged<ContractRow>; filters: ContractListFilters }) {
  const router = useRouter();
  const set = useUrlFilters();
  const status = filters.status ?? "";
  const health = filters.health ?? "";
  const columns: Column<ContractRow>[] = [
    {
      id: "customer",
      header: "Contract",
      cell: (r) => (
        <span className="block min-w-0">
          <span className="block truncate font-semibold text-fg">{r.customerName}</span>
          <span className="block text-xs text-fg-muted">{r.number}</span>
        </span>
      ),
      sortValue: (r) => r.customerName,
      csv: (r) => `${r.customerName} ${r.number}`,
    },
    {
      id: "status",
      header: "Status",
      cell: (r) => (
        <span className="flex flex-wrap gap-1.5">
          <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABELS[r.status]}</Badge>
          {r.pendingChange && <Badge tone="warning">Change waiting</Badge>}
        </span>
      ),
      sortValue: (r) => STATUS_LABELS[r.status],
      csv: (r) => STATUS_LABELS[r.status],
    },
    {
      id: "price",
      header: "Price",
      align: "right",
      className: "whitespace-nowrap",
      cell: (r) => (
        <span>
          {formatNaira(r.priceKobo)}
          <span className="block text-xs text-fg-muted">{PER_UNIT[r.pricing]}</span>
        </span>
      ),
      sortValue: (r) => r.priceKobo,
      csv: (r) => r.priceKobo / 100,
      hideBelow: "md",
    },
    {
      id: "minimum",
      header: "Minimum",
      cell: (r) => (r.minBirds ? `${n(r.minBirds)} a ${r.minPer}` : <span className="text-fg-subtle">None</span>),
      sortValue: (r) => r.minBirds,
      csv: (r) => (r.minBirds ? `${r.minBirds} a ${r.minPer}` : ""),
      hideBelow: "lg",
      defaultHidden: true,
      onPhone: false,
    },
    {
      id: "runs",
      header: "Runs",
      cell: (r) => (
        <span className="whitespace-nowrap">
          {formatRange({ from: r.startDate, to: r.terminatedOn ?? r.endDate })}
          {r.status === "active" && (
            <span
              className={
                r.endsIn <= RENEWAL_DAYS ? "block text-xs font-medium text-warning-fg" : "block text-xs text-fg-muted"
              }
            >
              Ends in {n(r.endsIn)} days
            </span>
          )}
        </span>
      ),
      sortValue: (r) => r.terminatedOn ?? r.endDate,
      csv: (r) => `${r.startDate} to ${r.terminatedOn ?? r.endDate}`,
      hideBelow: "md",
    },
    {
      id: "delivered",
      header: "Delivered",
      align: "right",
      cell: (r) =>
        r.fulfilment ? (
          <span className="whitespace-nowrap">
            {n(r.fulfilment.deliveredToDate)}
            {r.fulfilment.promisedToDate !== null && (
              <span className="text-fg-muted"> of {n(r.fulfilment.promisedToDate)}</span>
            )}
            {r.fulfilment.rate !== null && <span className="block text-xs text-fg-muted">{r.fulfilment.rate}%</span>}
          </span>
        ) : (
          <span className="text-fg-subtle">–</span>
        ),
      sortValue: (r) => r.fulfilment?.rate ?? null,
      csv: (r) => r.fulfilment?.deliveredToDate ?? null,
    },
    {
      id: "keeping",
      header: "Keeping to it",
      cell: (r) => {
        const s = shortfall(r);
        return r.status !== "active" ? (
          <span className="text-fg-subtle">–</span>
        ) : s ? (
          <Badge tone="danger">{s}</Badge>
        ) : (
          <Badge tone="success">Both sides</Badge>
        );
      },
      sortValue: (r) => (r.atRisk ? 0 : 1),
      csv: (r) => (r.status !== "active" ? "" : (shortfall(r) ?? "Both sides")),
    },
    {
      id: "owed",
      header: "Owed",
      align: "right",
      className: "whitespace-nowrap",
      cell: (r) =>
        r.fulfilment?.outstandingKobo ? (
          <span>
            {formatNaira(r.fulfilment.outstandingKobo)}
            {r.fulfilment.overdueKobo > 0 && (
              <span className="block text-xs font-medium text-danger-fg">
                {formatNaira(r.fulfilment.overdueKobo)} late
              </span>
            )}
          </span>
        ) : (
          <span className="text-fg-subtle">–</span>
        ),
      sortValue: (r) => r.fulfilment?.outstandingKobo ?? 0,
      csv: (r) => (r.fulfilment?.outstandingKobo ?? 0) / 100,
      hideBelow: "md",
    },
  ];
  return (
    <div className="space-y-3">
      <DataTable
        label="Contracts"
        rows={list.rows}
        columns={columns}
        getRowId={(r) => r.id}
        search={false}
        pageSize={list.size}
        csv={{ filename: "fowlex-contracts" }}
        onRowClick={(r) => router.push(`/contracts/${r.id}`)}
        rowLabel={(r) => `Open ${r.number}, ${r.customerName}`}
        filtered={!!(filters.q || status || health)}
        filterCount={[status, health].filter(Boolean).length}
        toolbar={
          <>
            <UrlSearch value={filters.q ?? ""} label="Search contracts" placeholder="Search by customer or number" />
            <FilterMenu label="Status" value={status} onChange={(v) => set({ status: v })} options={STATUSES} />
            <FilterMenu
              label="Show"
              value={health}
              onChange={(v) => set({ health: v })}
              options={HEALTH}
              anyLabel="All"
            />
          </>
        }
      />
      <UrlPager page={list.page} size={list.size} total={list.total} />
    </div>
  );
}

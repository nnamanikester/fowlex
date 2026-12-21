"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarClock, Download, Repeat, SlidersHorizontal, X } from "lucide-react";

import { SubscriptionPanel } from "./subscription-panel";
import { RenewalsForecast } from "./renewals-forecast";
import { Field, FormAlert } from "@/components/auth";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { PageTabs } from "@/components/kit/detail-layout";
import { EmptyState } from "@/components/kit/empty-state";
import { FilterMenu } from "@/components/kit/filter-menu";
import { done } from "@/components/kit/notify";
import { PageHeader } from "@/components/kit/page-header";
import { StatCardSkeleton, TableSkeleton } from "@/components/kit/skeletons";
import { StatCard } from "@/components/kit/stat-card";
import { type Column, DataTable } from "@/components/tables/data-table";
import { SavedViews } from "@/components/tables/saved-views";
import { ServerPager } from "@/components/tables/server-pager";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover } from "@/components/ui/popover";
import { type AuthError, authRequest } from "@/lib/auth/client";
import type { DeskRow } from "@/lib/billing/desk";
import { DESK_SORTABLE } from "@/lib/billing/desk-sorts";
import { downloadCsv, toCsv } from "@/lib/csv";
import { formatNaira } from "@/lib/money";
import { counted } from "@/lib/words";

type Desk = {
  rows: DeskRow[];
  total: number;
  page: number;
  size: number;
  counts: Record<string, number>;
  strip: { subscriptions: number; paying: number; mrrKobo: number; arpuKobo: number; trialing: number };
  plans: { key: string; name: string; versions: number[] }[];
};
/** Rows a page. */
export const PAGE_SIZE = 50;
const FILTER_KEYS = [
  "view",
  "q",
  "plan",
  "version",
  "interval",
  "status",
  "from",
  "to",
  "min",
  "max",
  "deal",
  "card",
] as const;
const VIEWS: { id: string; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "trialing", label: "Trialing" },
  { id: "trial_ending", label: "Trials ending in 7 days" },
  { id: "past_due", label: "Past due" },
  { id: "grace", label: "Grace" },
  { id: "read_only", label: "Read-only" },
  { id: "paused", label: "Paused" },
  { id: "cancelling", label: "Cancelling" },
  { id: "cancelled", label: "Cancelled" },
  { id: "deal_ending", label: "Deal ending soon" },
];
export const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  active: { label: "Active", tone: "success" },
  trialing: { label: "Trialing", tone: "info" },
  past_due: { label: "Past due", tone: "warning" },
  grace: { label: "Grace", tone: "warning" },
  read_only: { label: "Read-only", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};
const naira = (kobo: number) => formatNaira(kobo).replace(/\.00$/, "");
const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Africa/Lagos",
      })
    : "–";
const TABS = [
  { id: "list", label: "Subscriptions" },
  { id: "forecast", label: "Renewals, next 30 days" },
];

/**
 * The subscriptions desk (the subscriptions redo): views with counts and filters in the address,
 * the revenue of what's shown, a table that opens each subscription beside the list (its next
 * charge priced, payments, invoices, history and every change), changes to many at once, and the
 * renewals the next 30 days will charge.
 */
export function SubscriptionsDesk({
  canChange,
  canRefund,
  canCheck,
}: {
  canChange: boolean;
  canRefund: boolean;
  canCheck: boolean;
}) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const filters = React.useMemo(() => {
    const f: Record<string, string> = {};
    for (const k of FILTER_KEYS) {
      const v = params.get(k);
      if (v && !(k === "view" && v === "all")) f[k] = v;
    }
    return f;
  }, [params]);
  const tab = params.get("tab") === "forecast" ? "forecast" : "list";
  const open = params.get("open");
  const page = Math.max(1, Math.floor(Number(params.get("page"))) || 1);
  // The order the whole list is sorted by, on the server: a column the database can order.
  const sort = (DESK_SORTABLE as readonly string[]).includes(params.get("sort") ?? "") ? params.get("sort")! : "";
  const dir = sort && params.get("dir") === "desc" ? "desc" : sort ? "asc" : "";
  const order = React.useMemo((): Record<string, string> => (sort ? { sort, dir } : {}), [sort, dir]);
  const asked = new URLSearchParams({ ...filters, ...order }).toString();
  const key = new URLSearchParams({
    ...filters,
    ...order,
    ...(page > 1 && { page: String(page) }),
    size: String(PAGE_SIZE),
  }).toString();
  const q = filters.q ?? "";
  const [search, setSearch] = React.useState(q);
  const [loaded, setLoaded] = React.useState<{ key: string; data: Desk } | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [turn, setTurn] = React.useState(0);
  const [bulk, setBulk] = React.useState<{
    action: "extend_trial" | "move_charge";
    rows: DeskRow[];
    clear: () => void;
  } | null>(null);

  React.useEffect(() => {
    if (tab !== "list") return;
    let live = true;
    authRequest<Desk>(`/api/subscriptions/desk?${key}`, "GET")
      .then((data) => {
        if (!live) return;
        setLoaded({ key, data });
        setFailure(null);
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [key, tab, turn]);

  // A new view, filter or search starts at the first page; opening a subscription keeps the page.
  const go = React.useCallback(
    (next: Record<string, string | undefined>) => {
      const query = new URLSearchParams();
      for (const [k, v] of Object.entries({
        ...filters,
        ...order,
        ...(tab === "forecast" && { tab }),
        ...(open && { open }),
        ...(page > 1 && Object.keys(next).every((k) => k === "open") && { page: String(page) }),
        ...next,
      }))
        if (v) query.set(k, v);
      router.replace(query.size ? `${path}?${query}` : path, { scroll: false });
    },
    [filters, order, tab, open, page, router, path],
  );
  React.useEffect(() => {
    if (search.trim() === q) return;
    const t = setTimeout(() => go({ q: search.trim() || undefined }), 300);
    return () => clearTimeout(t);
  }, [search, q, go]);
  const data = loaded?.data;
  const stale = loaded && loaded.key !== key;
  const plan = data?.plans.find((p) => p.key === filters.plan);

  const columns: Column<DeskRow>[] = [
    {
      id: "business",
      header: "Business",
      cell: (r) => <span className="font-semibold text-fg">{r.business || "A business"}</span>,
      sortValue: (r) => r.business,
      csv: (r) => r.business,
    },
    {
      id: "plan",
      header: "Plan",
      cell: (r) => (
        <span>
          {r.plan.name} <span className="font-mono text-xs text-fg-subtle">v{r.plan.version}</span>
          {r.pending && <span className="block text-xs text-fg-muted">→ {r.pending} at renewal</span>}
        </span>
      ),
      csv: (r) => `${r.plan.name} v${r.plan.version}`,
    },
    {
      id: "status",
      header: "Status",
      cell: (r) => (
        <span className="flex flex-wrap gap-1">
          <Badge tone={STATUS[r.status]?.tone ?? "neutral"}>{STATUS[r.status]?.label ?? r.status}</Badge>
          {r.paused && <Badge>Paused</Badge>}
          {r.cancelAtPeriodEnd && r.status !== "cancelled" && <Badge tone="warning">Cancelling</Badge>}
        </span>
      ),
      sortValue: (r) => r.status,
      csv: (r) => [r.status, r.paused && "paused", r.cancelAtPeriodEnd && "cancelling"].filter(Boolean).join(" "),
    },
    {
      id: "terms",
      header: "Interval and farms",
      cell: (r) => `${r.interval === "yearly" ? "Yearly" : "Monthly"} · ${counted(r.farms, "farm")}`,
      csv: (r) => `${r.interval}, ${r.farms}`,
      hideBelow: "lg",
    },
    {
      id: "mrr",
      header: "A month",
      cell: (r) => (
        <span className="num">
          {naira(r.monthlyKobo)}
          {r.deal && (
            <span className="block text-xs text-fg-muted">
              deal {r.deal.kind === "percent" ? `${r.deal.value}% off` : naira(r.deal.value)}
            </span>
          )}
        </span>
      ),
      csv: (r) => r.monthlyKobo / 100,
      align: "right",
      // Every subscription shown, from the server, not only this page.
      total: () => naira(data?.strip.mrrKobo ?? 0),
      totalCsv: () => (data?.strip.mrrKobo ?? 0) / 100,
    },
    {
      id: "pays",
      header: "Each period",
      cell: (r) => <span className="num">{naira(r.totalKobo)}</span>,
      csv: (r) => r.totalKobo / 100,
      align: "right",
      hideBelow: "lg",
      defaultHidden: true,
    },
    {
      id: "next",
      header: "Next charge",
      cell: (r) =>
        r.status === "trialing" && r.trialEndsAt ? <span>Trial ends {day(r.trialEndsAt)}</span> : day(r.nextChargeAt),
      sortValue: (r) => r.nextChargeAt ?? "",
      csv: (r) => r.nextChargeAt ?? "",
      hideBelow: "md",
    },
    {
      id: "card",
      header: "Card",
      cell: (r) => (r.hasCard ? "On file" : <span className="text-fg-muted">None</span>),
      csv: (r) => (r.hasCard ? "yes" : "no"),
      hideBelow: "lg",
    },
  ];

  const activeFilters = Object.entries(filters).filter(([k]) => k !== "view" && k !== "q");
  const FILTER_LABEL: Record<string, (v: string) => string> = {
    plan: (v) => `Plan: ${data?.plans.find((p) => p.key === v)?.name ?? v}`,
    version: (v) => `Version ${v}`,
    interval: (v) => (v === "yearly" ? "Yearly" : "Monthly"),
    status: (v) => STATUS[v]?.label ?? v,
    from: (v) => `Charged from ${v}`,
    to: (v) => `Charged to ${v}`,
    min: (v) => `From ₦${Number(v).toLocaleString("en-NG")} a month`,
    max: (v) => `Up to ₦${Number(v).toLocaleString("en-NG")} a month`,
    deal: (v) => (v === "yes" ? "With a deal" : "No deal"),
    card: (v) => (v === "yes" ? "Card on file" : "No card"),
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Subscriptions"
        description="Every business's subscription, priced as it's charged: who pays what, what's due, and what needs a hand."
      />
      <PageTabs tabs={TABS} tab={tab} path="/subscriptions" query={tab === "forecast" ? {} : filters} />
      {tab === "forecast" ? (
        <RenewalsForecast onOpen={(id) => go({ open: id })} />
      ) : (
        <>
          <section aria-label="What's shown, at a glance" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {data ? (
              <>
                <StatCard label="Subscriptions" value={data.strip.subscriptions.toLocaleString("en-NG")} />
                <StatCard label="Paying" value={data.strip.paying.toLocaleString("en-NG")} />
                <StatCard
                  label="Monthly revenue"
                  // To the naira, so it fits on one line; the table's total keeps the kobo.
                  value={naira(Math.round(data.strip.mrrKobo / 100) * 100)}
                  hint="Before VAT; yearly ÷ 12"
                  className="col-span-2 lg:col-span-1"
                />
                <StatCard label="A month per paying business" value={naira(data.strip.arpuKobo)} />
                <StatCard label="On trial" value={data.strip.trialing.toLocaleString("en-NG")} />
              </>
            ) : (
              [0, 1, 2, 3, 4].map((i) => <StatCardSkeleton key={i} spark={false} />)
            )}
          </section>

          <SavedViews
            storageKey="subscriptions"
            current={filters}
            onApply={(f) => {
              const q = new URLSearchParams(f);
              router.replace(q.size ? `${path}?${q}` : path, { scroll: false });
            }}
            views={VIEWS.map((v) => ({
              id: v.id,
              label: v.label,
              filters: (v.id === "all" ? {} : { view: v.id }) as Record<string, string>,
              count: data?.counts[v.id],
            }))}
          />

          {activeFilters.length > 0 && (
            <ul aria-label="Filters on" className="flex flex-wrap gap-2">
              {activeFilters.map(([k, v]) => (
                <li key={k}>
                  <button
                    type="button"
                    onClick={() => go({ [k]: undefined, ...(k === "plan" && { version: undefined }) })}
                    className="focus-ring inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-fg hover:bg-surface-subtle"
                    aria-label={`Remove ${FILTER_LABEL[k]?.(v) ?? k}`}
                  >
                    {FILTER_LABEL[k]?.(v) ?? v} <X className="size-3" aria-hidden />
                  </button>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  className="text-xs font-semibold text-brand-fg hover:underline"
                  onClick={() => go(Object.fromEntries(activeFilters.map(([k]) => [k, undefined])))}
                >
                  Clear all
                </button>
              </li>
            </ul>
          )}

          {failure && <FormAlert title={failure.message} />}
          {!data && !failure ? (
            <TableSkeleton rows={10} columns={6} />
          ) : (
            data && (
              <div className={stale ? "space-y-3 opacity-60 transition-opacity" : "space-y-3"} aria-busy={!!stale}>
                <DataTable
                  label="Subscriptions"
                  rows={data.rows}
                  columns={columns}
                  getRowId={(r) => r.businessId}
                  search={false}
                  rowLabel={(r) => `Open ${r.business}`}
                  onRowClick={(r) => go({ open: r.businessId })}
                  keyboard
                  filterCount={activeFilters.length}
                  pageSize={PAGE_SIZE}
                  filtered={Object.keys(filters).length > 0}
                  csv={{ filename: "fowlex-subscriptions" }}
                  server={{
                    sort: sort ? { id: sort, dir: dir === "desc" ? "desc" : "asc" } : undefined,
                    sortable: DESK_SORTABLE,
                    onSort: (next) => go({ sort: next?.id, dir: next?.dir === "desc" ? "desc" : undefined }),
                    csvHref: `/api/subscriptions/desk/export${asked ? `?${asked}` : ""}`,
                  }}
                  selectable={{
                    label: (r) => r.business,
                    actions: (rows, clear) => (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => exportRows(rows)}>
                          <Download aria-hidden /> Export
                        </Button>
                        {canChange && <BulkButtons rows={rows} clear={clear} onOpen={setBulk} />}
                      </>
                    ),
                  }}
                  toolbar={
                    <>
                      <label className="relative block min-w-0 flex-1 sm:max-w-xs">
                        <span className="sr-only">Search subscriptions</span>
                        <input
                          type="search"
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                          placeholder="Search by business"
                          className="focus-ring h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm"
                        />
                      </label>
                      <FilterMenu
                        label="Plan"
                        value={filters.plan ?? ""}
                        options={data.plans.map((p) => ({ value: p.key, label: p.name }))}
                        onChange={(v) => go({ plan: v || undefined, version: undefined })}
                      />
                      {plan && plan.versions.length > 1 && (
                        <FilterMenu
                          label="Version"
                          value={filters.version ?? ""}
                          options={plan.versions.map((v) => ({ value: String(v), label: `v${v}` }))}
                          onChange={(v) => go({ version: v || undefined })}
                        />
                      )}
                      <FilterMenu
                        label="Status"
                        value={filters.status ?? ""}
                        options={Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label }))}
                        onChange={(v) => go({ status: v || undefined })}
                      />
                      <FilterMenu
                        label="Interval"
                        value={filters.interval ?? ""}
                        options={[
                          { value: "monthly", label: "Monthly" },
                          { value: "yearly", label: "Yearly" },
                        ]}
                        onChange={(v) => go({ interval: v || undefined })}
                      />
                      <MoreFilters filters={filters} onApply={go} />
                    </>
                  }
                  empty={
                    <EmptyState
                      icon={<Repeat />}
                      title="No subscriptions yet"
                      description="Each business's subscription shows here once it signs up: its plan, what it pays and when it's next charged."
                    />
                  }
                />
                <ServerPager
                  page={data.page}
                  size={data.size}
                  total={data.total}
                  onPage={(p) => go({ page: p > 1 ? String(p) : undefined })}
                />
              </div>
            )
          )}
        </>
      )}

      <SubscriptionPanel
        businessId={open}
        onClose={() => go({ open: undefined })}
        canChange={canChange}
        canRefund={canRefund}
        canCheck={canCheck}
        onChanged={() => setTurn((t) => t + 1)}
      />
      {bulk && (
        <BulkSheet
          {...bulk}
          onClose={() => setBulk(null)}
          onDone={() => {
            bulk.clear();
            setBulk(null);
            setTurn((t) => t + 1);
          }}
        />
      )}
    </div>
  );
}

/** The ticked rows as a CSV, as the table's own export writes them. */
function exportRows(rows: DeskRow[]) {
  downloadCsv(
    "fowlex-subscriptions-ticked.csv",
    toCsv(
      [
        "Business",
        "Plan",
        "Version",
        "Status",
        "Interval",
        "Farms",
        "A month (₦)",
        "Each period (₦)",
        "Next charge",
        "Card",
      ],
      rows.map((r) => [
        r.business,
        r.plan.name,
        r.plan.version,
        r.status,
        r.interval,
        r.farms,
        r.monthlyKobo / 100,
        r.totalKobo / 100,
        r.nextChargeAt ?? "",
        r.hasCard ? "yes" : "no",
      ]),
    ),
  );
}

/** Next charge between two days, monthly revenue between two amounts, a deal, a card. */
function MoreFilters({
  filters,
  onApply,
}: {
  filters: Record<string, string>;
  onApply: (f: Record<string, string | undefined>) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [v, setV] = React.useState({ from: "", to: "", min: "", max: "", deal: "", card: "" });
  const count = ["from", "to", "min", "max", "deal", "card"].filter((k) => filters[k]).length;
  // Opening starts from the filters on now.
  const toggle = (o: boolean) => {
    if (o)
      setV({
        from: filters.from ?? "",
        to: filters.to ?? "",
        min: filters.min ?? "",
        max: filters.max ?? "",
        deal: filters.deal ?? "",
        card: filters.card ?? "",
      });
    setOpen(o);
  };
  return (
    <Popover
      open={open}
      onOpenChange={toggle}
      label="More filters"
      className="w-80 p-4"
      anchor={
        <Button size="sm" variant="secondary" aria-expanded={open} onClick={() => toggle(!open)}>
          <SlidersHorizontal aria-hidden /> More{count ? ` (${count})` : ""}
        </Button>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          onApply(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x || undefined])));
          setOpen(false);
        }}
      >
        <p className="text-xs font-semibold text-fg-muted">Next charge</p>
        <div className="grid grid-cols-2 gap-2">
          <Field id="f-from" label="From">
            {(a) => <Input {...a} type="date" value={v.from} onChange={(e) => setV({ ...v, from: e.target.value })} />}
          </Field>
          <Field id="f-to" label="To">
            {(a) => <Input {...a} type="date" value={v.to} onChange={(e) => setV({ ...v, to: e.target.value })} />}
          </Field>
        </div>
        <p className="text-xs font-semibold text-fg-muted">A month (₦)</p>
        <div className="grid grid-cols-2 gap-2">
          <Field id="f-min" label="At least">
            {(a) => (
              <Input
                {...a}
                inputMode="numeric"
                value={v.min}
                onChange={(e) => setV({ ...v, min: e.target.value.replace(/\D/g, "") })}
              />
            )}
          </Field>
          <Field id="f-max" label="At most">
            {(a) => (
              <Input
                {...a}
                inputMode="numeric"
                value={v.max}
                onChange={(e) => setV({ ...v, max: e.target.value.replace(/\D/g, "") })}
              />
            )}
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-2 text-sm">
          {(
            [
              ["deal", "Deal", "With a deal", "No deal"],
              ["card", "Card", "On file", "None"],
            ] as const
          ).map(([k, label, yes, no]) => (
            <label key={k} className="space-y-1">
              <span className="block text-sm font-semibold text-fg">{label}</span>
              <select
                aria-label={label}
                value={v[k]}
                onChange={(e) => setV({ ...v, [k]: e.target.value })}
                className="h-10 w-full rounded-lg border border-line-strong bg-surface px-2 text-sm text-fg"
              >
                <option value="">Any</option>
                <option value="yes">{yes}</option>
                <option value="no">{no}</option>
              </select>
            </label>
          ))}
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button
            size="sm"
            variant="ghost"
            type="button"
            onClick={() => setV({ from: "", to: "", min: "", max: "", deal: "", card: "" })}
          >
            Reset
          </Button>
          <Button size="sm" type="submit">
            Apply
          </Button>
        </div>
      </form>
    </Popover>
  );
}

const onTrial = (r: DeskRow) => r.status === "trialing";
const renews = (r: DeskRow) => r.status === "active";
const isAre = (n: number) => (n === 1 ? "is" : "are");

/**
 * The bulk bar's changes: each opens only when some ticked rows can take it; otherwise it stays,
 * locked, saying why ("None of the 3 ticked are on trial").
 */
function BulkButtons({
  rows,
  clear,
  onOpen,
}: {
  rows: DeskRow[];
  clear: () => void;
  onOpen: (b: { action: "extend_trial" | "move_charge"; rows: DeskRow[]; clear: () => void }) => void;
}) {
  const trials = rows.filter(onTrial).length;
  const active = rows.filter(renews).length;
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={!trials}
        reason={trials ? undefined : `None of the ${rows.length} ticked ${isAre(rows.length)} on trial.`}
        onClick={() => onOpen({ action: "extend_trial", rows, clear })}
      >
        Extend trials{trials && trials < rows.length ? ` (${trials})` : ""}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        disabled={!active}
        reason={active ? undefined : `None of the ${rows.length} ticked ${isAre(rows.length)} active, so none renews.`}
        onClick={() => onOpen({ action: "move_charge", rows, clear })}
      >
        <CalendarClock aria-hidden /> Move next charge{active && active < rows.length ? ` (${active})` : ""}
      </Button>
    </>
  );
}

/**
 * Extend trials or move next charges for the ticked rows that can take it, each audited with the
 * reason; it leads with how many change, and says the rest are left as they are.
 */
function BulkSheet({
  action,
  rows,
  onClose,
  onDone,
}: {
  action: "extend_trial" | "move_charge";
  rows: DeskRow[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [days, setDays] = React.useState("7");
  const [date, setDate] = React.useState("");
  const [skipped, setSkipped] = React.useState<{ business: string; why: string }[] | null>(null);
  const extend = action === "extend_trial";
  const changing = rows.filter(extend ? onTrial : renews);
  const left = rows.length - changing.length;
  return (
    <ConfirmSheet
      open
      onClose={skipped ? onDone : onClose}
      title={extend ? `Extend ${counted(changing.length, "trial")}` : `Move ${counted(changing.length, "next charge")}`}
      consequences={[
        extend
          ? `${counted(changing.length, "trial")} ${changing.length === 1 ? "ends" : "end"} ${days || "?"} days later; nothing is charged until then.`
          : `${counted(changing.length, "subscription")} ${isAre(changing.length)} next charged on ${date || "the day you choose"}, on the morning run (about 6:30am Lagos time); the period ends then.`,
        ...(left
          ? [
              `${counted(left, "other ticked subscription")} ${extend ? "not on trial" : "not active"} ${isAre(left)} left as ${left === 1 ? "it is" : "they are"}.`,
            ]
          : []),
        "Each change is in the audit log with your reason.",
      ]}
      confirmLabel={extend ? "Extend them" : "Move them"}
      ready={extend ? Number(days) >= 1 && Number(days) <= 90 : !!date}
      notReadyReason={extend ? "Extend by 1 to 90 days." : "Choose the day."}
      onConfirm={async (reason) => {
        const res = await authRequest<{ changed: number; skipped: { business: string; why: string }[] }>(
          "/api/subscriptions/bulk",
          "POST",
          {
            action,
            businessIds: changing.map((r) => r.businessId),
            reason,
            ...(extend ? { days: Number(days) } : { date }),
          },
        );
        done(`${counted(res.changed, "subscription")} changed`);
        if (res.skipped.length) {
          setSkipped(res.skipped);
          throw {
            status: 0,
            code: "partly",
            message: `${counted(res.skipped.length, "subscription")} couldn't be changed: ${res.skipped.map((s) => `${s.business} (${s.why})`).join(", ")}`,
          };
        }
        onDone();
      }}
    >
      {extend ? (
        <Field id="bulk-days" label="Extend by (days)">
          {(a) => (
            <Input
              {...a}
              inputMode="numeric"
              value={days}
              onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))}
            />
          )}
        </Field>
      ) : (
        <Field id="bulk-date" label="Next charge on">
          {(a) => <Input {...a} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>
      )}
    </ConfirmSheet>
  );
}

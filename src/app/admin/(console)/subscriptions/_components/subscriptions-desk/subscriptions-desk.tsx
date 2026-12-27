"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Download, Repeat, X } from "lucide-react";

import { SubscriptionPanel } from "../subscription-panel";
import { RenewalsForecast } from "../renewals-forecast";
import { FormAlert } from "@/components/auth";
import { PageTabs } from "@/components/kit/detail-layout";
import { EmptyState } from "@/components/kit/empty-state";
import { FilterMenu } from "@/components/kit/filter-menu";
import { PageHeader } from "@/components/kit/page-header";
import { StatCardSkeleton, TableSkeleton } from "@/components/kit/skeletons";
import { StatCard } from "@/components/kit/stat-card";
import { type Column, DataTable } from "@/components/tables/data-table";
import { SavedViews } from "@/components/tables/saved-views";
import { ServerPager } from "@/components/tables/server-pager";
import { Button } from "@/components/ui/button";
import { type AuthError, authRequest } from "@/lib/auth/client";
import type { DeskRow } from "@/lib/billing/desk";
import { DESK_SORTABLE } from "@/lib/billing/desk-sorts";

import { BulkButtons } from "./bulk-buttons";
import { BulkSheet } from "./bulk-sheet";
import { deskColumns } from "./columns";
import { exportRows } from "./export-rows";
import { type Desk, FILTER_KEYS, PAGE_SIZE, STATUS, TABS, VIEWS, naira } from "./helpers";
import { MoreFilters } from "./more-filters";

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

  const columns: Column<DeskRow>[] = deskColumns(data?.strip.mrrKobo);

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

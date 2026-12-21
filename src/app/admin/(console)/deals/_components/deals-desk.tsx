"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Handshake, Plus, X } from "lucide-react";

import { AgreeDeal } from "./agree-deal";
import { DealPanel } from "./deal-panel";
import { APPLIES, dates, day, naira, STATE, terms as dealWords } from "./words";
import { FormAlert } from "@/components/auth";
import { EmptyState } from "@/components/kit/empty-state";
import { FilterMenu } from "@/components/kit/filter-menu";
import { PageHeader } from "@/components/kit/page-header";
import { StatCardSkeleton, TableSkeleton } from "@/components/kit/skeletons";
import { StatCard } from "@/components/kit/stat-card";
import { type Column, DataTable } from "@/components/tables/data-table";
import { SavedViews } from "@/components/tables/saved-views";
import { ServerPager } from "@/components/tables/server-pager";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { countsNow } from "@/lib/billing/deal-counts";
import type { DealRow } from "@/lib/billing/deal-desk";
import { cn } from "@/lib/utils";

type Desk = {
  rows: DealRow[];
  page: number;
  size: number;
  total: number;
  counts: Record<string, number>;
  /** The totals row, over every deal in the view and filters. */
  sums: { forgoneMonthlyKobo: number; forgoneTotalKobo: number };
  strip: {
    active: number;
    forgoneMonthlyKobo: number;
    forgoneTotalKobo: number;
    endingSoon: number;
    byMonth: { month: string; kobo: number }[];
  };
};

const VIEWS = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "scheduled", label: "Scheduled" },
  { id: "ending", label: "Ending in 14 days" },
  { id: "ended", label: "Ended" },
];
const FILTERS = ["view", "q", "kind", "applies", "page"] as const;
const SIZE = 50;
const monthName = (key: string) =>
  new Date(`${key}-01T12:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });

/**
 * The Deals desk (the deals redo): every deal agreed, in views with counts and filters in the
 * address; what deals forgo a month now and have forgone in all, month by month; each deal beside
 * the list with its history, its dates moved or ended with a reason; and agreeing a new one with
 * its price before and after, as the business will be charged.
 */
export function DealsDesk({ canChange }: { canChange: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const filters = React.useMemo(() => {
    const f: Record<string, string> = {};
    for (const k of FILTERS) {
      const v = params.get(k);
      if (v && !(k === "view" && v === "all") && !(k === "page" && v === "1")) f[k] = v;
    }
    return f;
  }, [params]);
  const open = params.get("open");
  const agreeing = params.get("agree");
  const key = new URLSearchParams({ ...filters, size: String(SIZE) }).toString();
  const [loaded, setLoaded] = React.useState<{ key: string; data: Desk } | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [turn, setTurn] = React.useState(0);
  const [q, setQ] = React.useState(filters.q ?? "");

  React.useEffect(() => {
    let live = true;
    authRequest<Desk>(`/api/deals?${key}`, "GET")
      .then((data) => {
        if (!live) return;
        setLoaded({ key, data });
        setFailure(null);
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [key, turn]);

  const go = (next: Record<string, string | undefined>) => {
    const out = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...filters, ...(open && { open }), ...next })) if (v) out.set(k, v);
    router.replace(out.size ? `${path}?${out}` : path, { scroll: false });
  };
  // The search box is the server's: it asks a moment after typing stops.
  React.useEffect(() => {
    if ((filters.q ?? "") === q.trim()) return;
    const timer = setTimeout(() => go({ q: q.trim() || undefined, page: undefined }), 300);
    return () => clearTimeout(timer);
    // `go` changes every render; only the text matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const data = loaded?.data;
  const stale = !!loaded && loaded.key !== key;
  const refresh = () => setTurn((t) => t + 1);

  const sums = data?.sums ?? { forgoneMonthlyKobo: 0, forgoneTotalKobo: 0 };
  const columns: Column<DealRow>[] = [
    {
      id: "business",
      header: "Business",
      cell: (r) => (
        <span className="block min-w-0">
          <span className="block font-semibold text-fg">{r.business || "A business"}</span>
          <span className="block text-xs text-fg-muted">{r.plan ? `${r.plan}, ${r.interval}` : "No subscription"}</span>
        </span>
      ),
      sortValue: (r) => r.business,
      csv: (r) => r.business,
    },
    {
      id: "deal",
      header: "Deal",
      cell: (r) => (
        <span className="block">
          <span className="block font-medium text-fg">{dealWords(r)}</span>
          <span className="block text-xs text-fg-muted">{APPLIES[r.applies]}</span>
        </span>
      ),
      sortValue: (r) => (r.kind === "percent" ? r.value : -r.value),
      csv: (r) => `${dealWords(r)}; ${APPLIES[r.applies]}`,
    },
    {
      id: "dates",
      header: "Dates",
      cell: (r) => <span className="text-sm text-fg-muted">{dates(r)}</span>,
      sortValue: (r) => r.startsAt,
      csv: (r) => dates(r),
      hideBelow: "md",
    },
    {
      id: "state",
      header: "State",
      cell: (r) => <Badge tone={STATE[r.state].tone}>{STATE[r.state].label}</Badge>,
      sortValue: (r) => r.state,
      csv: (r) => r.state,
    },
    {
      id: "month",
      header: "Forgone a month",
      // A scheduled deal says what it will forgo, from its start; only active deals count in the total.
      cell: (r) =>
        !countsNow(r) && r.state === "scheduled" && r.forgoneMonthlyKobo ? (
          <span className="num text-fg-muted">
            {naira(r.forgoneMonthlyKobo)}
            <span className="block text-xs">from {day(r.startsAt)}</span>
          </span>
        ) : (
          <span className={cn("num", !r.forgoneMonthlyKobo && "text-fg-subtle")}>{naira(r.forgoneMonthlyKobo)}</span>
        ),
      sortValue: (r) => r.forgoneMonthlyKobo,
      csv: (r) => r.forgoneMonthlyKobo / 100,
      align: "right",
      total: () => naira(sums.forgoneMonthlyKobo),
    },
    {
      id: "total",
      header: "Forgone in all",
      cell: (r) => <span className="num">{naira(r.forgoneTotalKobo)}</span>,
      sortValue: (r) => r.forgoneTotalKobo,
      csv: (r) => r.forgoneTotalKobo / 100,
      align: "right",
      hideBelow: "lg",
      total: () => naira(sums.forgoneTotalKobo),
    },
    {
      id: "by",
      header: "Agreed by",
      cell: (r) => <span className="text-fg-muted">{r.byName || "Fowlex"}</span>,
      csv: (r) => r.byName,
      hideBelow: "lg",
      defaultHidden: true,
    },
  ];
  const chips = (["kind", "applies"] as const).filter((k) => filters[k]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Deals"
        description="Prices agreed with one business: a percentage off or a fixed price, for a while or until changed. What each costs Fowlex, in revenue forgone."
        actions={
          canChange ? (
            <Button onClick={() => go({ agree: "1" })}>
              <Plus aria-hidden /> Agree a deal
            </Button>
          ) : undefined
        }
      />

      <section aria-label="What deals cost" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {data ? (
          <>
            <StatCard label="Active deals" value={data.strip.active.toLocaleString("en-NG")} />
            <StatCard
              label="Forgone a month"
              value={naira(data.strip.forgoneMonthlyKobo)}
              hint="Active deals, before VAT; yearly ÷ 12"
            />
            <StatCard label="Forgone in all" value={naira(data.strip.forgoneTotalKobo)} hint="Taken off payments" />
            <StatCard
              label="Ending in 14 days"
              value={data.strip.endingSoon.toLocaleString("en-NG")}
              hint="Owners are told 7 days before"
            />
          </>
        ) : (
          [0, 1, 2, 3].map((i) => <StatCardSkeleton key={i} spark={false} />)
        )}
      </section>

      {data && <ByMonth months={data.strip.byMonth} />}

      <SavedViews
        storageKey="deals"
        current={Object.fromEntries(Object.entries(filters).filter(([k]) => k !== "page" && k !== "q"))}
        onApply={(f) => go({ view: f.view, kind: f.kind, applies: f.applies, page: undefined })}
        views={VIEWS.map((v) => ({
          id: v.id,
          label: v.label,
          filters: (v.id === "all" ? {} : { view: v.id }) as Record<string, string>,
          count: data?.counts[v.id],
        }))}
      />

      {chips.length > 0 && (
        <ul aria-label="Filters on" className="flex flex-wrap gap-2">
          {chips.map((k) => {
            const label =
              k === "kind" ? (filters.kind === "percent" ? "Percentage off" : "Fixed price") : APPLIES[filters.applies];
            return (
              <li key={k}>
                <button
                  type="button"
                  onClick={() => go({ [k]: undefined, page: undefined })}
                  className="focus-ring inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-fg hover:bg-surface-subtle"
                  aria-label={`Remove ${label}`}
                >
                  {label} <X className="size-3" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {failure && <FormAlert title={failure.message} />}
      {!data && !failure ? (
        <TableSkeleton rows={8} columns={6} />
      ) : (
        data && (
          <div className={cn("space-y-3", stale && "opacity-60 transition-opacity")} aria-busy={stale}>
            <DataTable
              label="Deals"
              rows={data.rows}
              columns={columns}
              getRowId={(r) => r.id}
              search={false}
              rowLabel={(r) => `Open ${dealWords(r)} for ${r.business}`}
              onRowClick={(r) => go({ open: r.id })}
              keyboard
              pageSize={SIZE}
              filterCount={chips.length}
              filtered={Object.keys(filters).length > 0}
              csv={{ filename: `fowlex-deals${filters.view ? `-${filters.view}` : ""}` }}
              toolbar={
                <>
                  <label className="relative block min-w-0 flex-1 sm:max-w-xs">
                    <span className="sr-only">Search deals</span>
                    <input
                      type="search"
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                      placeholder="Search by business or reason"
                      className="focus-ring h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm text-fg placeholder:text-fg-subtle"
                    />
                  </label>
                  <FilterMenu
                    label="Kind"
                    value={filters.kind ?? ""}
                    options={[
                      { value: "percent", label: "Percentage off" },
                      { value: "fixed", label: "Fixed price" },
                    ]}
                    onChange={(v) => go({ kind: v || undefined, page: undefined })}
                  />
                  <FilterMenu
                    label="For"
                    value={filters.applies ?? ""}
                    options={Object.entries(APPLIES).map(([value, label]) => ({ value, label }))}
                    onChange={(v) => go({ applies: v || undefined, page: undefined })}
                  />
                </>
              }
              empty={
                <EmptyState
                  icon={<Handshake />}
                  title="No deals here"
                  description="A deal is a price agreed with one business. Agree one, and it shows here with what it costs."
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

      <DealPanel id={open} onClose={() => go({ open: undefined })} canChange={canChange} onChanged={refresh} />
      {canChange && (
        <AgreeDeal
          key={agreeing ?? "closed"}
          open={!!agreeing}
          businessId={agreeing && agreeing !== "1" ? agreeing : null}
          onClose={() => go({ agree: undefined })}
          onDone={() => {
            go({ agree: undefined });
            refresh();
          }}
        />
      )}
    </div>
  );
}

/** Revenue forgone, month by month, over the last year: a bar each, the figure on hover and for screen readers. */
function ByMonth({ months }: { months: { month: string; kobo: number }[] }) {
  const most = Math.max(1, ...months.map((m) => m.kobo));
  const total = months.reduce((n, m) => n + m.kobo, 0);
  return (
    <section aria-label="Forgone by month" className="rounded-xl border border-line bg-surface p-5 shadow-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-fg-heading">Forgone by month</h2>
        <p className="text-sm text-fg-muted">
          <span className="num font-semibold text-fg">{naira(total)}</span> in the last 12 months
        </p>
      </div>
      <ol className="mt-4 grid h-28 grid-cols-12 items-end gap-1.5 sm:gap-2">
        {months.map((m) => (
          <li
            key={m.month}
            className="flex h-full flex-col justify-end gap-1"
            title={`${monthName(m.month)}: ${naira(m.kobo)}`}
          >
            <span className="sr-only">
              {monthName(m.month)}: {naira(m.kobo)}
            </span>
            <span
              aria-hidden
              className={cn("w-full rounded-t-md", m.kobo ? "bg-brand" : "bg-surface-muted")}
              style={{ height: `${Math.max(4, (m.kobo / most) * 100)}%` }}
            />
            <span aria-hidden className="text-center text-[10px] text-fg-subtle sm:text-xs">
              {monthName(m.month).slice(0, 1)}
              <span className="hidden sm:inline">{monthName(m.month).slice(1)}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

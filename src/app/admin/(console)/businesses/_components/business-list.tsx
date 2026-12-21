"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { FormAlert } from "@/components/auth";
import { FilterMenu } from "@/components/kit/filter-menu";
import { TableSkeleton } from "@/components/kit/skeletons";
import { type Column, DataTable } from "@/components/tables/data-table";
import { SavedViews } from "@/components/tables/saved-views";
import { ServerPager } from "@/components/tables/server-pager";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { STATUS_LABELS, SUBSCRIPTION_STATUSES, type SubscriptionStatus } from "@/lib/billing/status";
import { formatNaira } from "@/lib/money";
import { DIRECTORY_SORTABLE } from "@/lib/admin/directory-sorts";
import { cn } from "@/lib/utils";

/** One business as the console lists it (src/lib/admin/businesses.ts). */
export type BusinessRow = {
  id: string;
  name: string;
  slug: string;
  status: "active" | "suspended" | "closed";
  owner: { name: string; email: string } | null;
  plan: { name: string; version: number } | null;
  subscription: {
    status: SubscriptionStatus;
    interval: "monthly" | "yearly";
    trialEndsAt: string | null;
    nextChargeAt: string | null;
    paused: boolean;
  } | null;
  mrrKobo: number;
  farms: number;
  people: number;
  lastActiveAt: string | null;
  lastCharge: "paid" | "failed" | null;
  health: ("payment_failing" | "use_falling")[];
  createdAt: string | null;
};

type Views = "all" | "past_due" | "trialing" | "at_risk" | "suspended";
type Listing = {
  businesses: BusinessRow[];
  total: number;
  page: number;
  size: number;
  counts: Record<Views, number>;
  plans: string[];
  /** Over every business that matches, not only the page. */
  totals: { mrrKobo: number };
};

export const SUB_TONES: Record<SubscriptionStatus, BadgeTone> = {
  trialing: "info",
  active: "success",
  past_due: "warning",
  grace: "warning",
  read_only: "neutral",
  cancelled: "neutral",
};

const DAY = 86_400_000;
/** "Today", "Yesterday", "5 days ago", "3 weeks ago", or the date. */
export function lastSeen(iso: string | null, now = Date.now()) {
  if (!iso) return "Never";
  const days = Math.floor((now - Date.parse(iso)) / DAY);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";

const HEALTH = { payment_failing: "Payments failing", use_falling: "Use falling" } as const;

const COLUMNS: Column<BusinessRow>[] = [
  {
    id: "name",
    header: "Business",
    cell: (b) => (
      <span className="block min-w-0">
        <Link href={`/businesses/${b.id}`} className="block truncate font-semibold text-fg hover:underline">
          {b.name}
        </Link>
        <span className="block truncate text-xs text-fg-subtle">{b.owner?.email ?? b.slug}</span>
      </span>
    ),
    sortValue: (b) => b.name,
    csv: (b) => b.name,
  },
  {
    id: "owner",
    onPhone: false,
    header: "Owner",
    cell: (b) => b.owner?.name ?? <span className="text-fg-subtle">None</span>,
    csv: (b) => (b.owner ? `${b.owner.name} <${b.owner.email}>` : ""),
    defaultHidden: true,
  },
  {
    id: "plan",
    header: "Plan",
    cell: (b) => b.plan?.name ?? <span className="text-fg-subtle">None</span>,
    csv: (b) => b.plan?.name ?? "",
    hideBelow: "md",
  },
  {
    id: "status",
    header: "Status",
    cell: (b) =>
      // Suspended or closed wins: one badge, with the subscription's own status in its tooltip,
      // as the business page's header shows it.
      b.status !== "active" ? (
        <span
          title={
            b.subscription
              ? `Subscription: ${b.subscription.paused ? "Paused" : STATUS_LABELS[b.subscription.status]}`
              : "No subscription"
          }
        >
          <Badge tone="danger">{b.status === "suspended" ? "Suspended" : "Closed"}</Badge>
        </span>
      ) : (
        <span className="flex flex-wrap gap-1">
          {b.subscription ? (
            <Badge tone={SUB_TONES[b.subscription.status]}>
              {b.subscription.paused ? "Paused" : STATUS_LABELS[b.subscription.status]}
            </Badge>
          ) : (
            <Badge>No subscription</Badge>
          )}
        </span>
      ),
    csv: (b) => [b.status, b.subscription?.status ?? "none"].join(" / "),
  },
  {
    id: "farms",
    onPhone: false,
    header: "Farms",
    cell: (b) => b.farms,
    csv: (b) => b.farms,
    align: "right",
    hideBelow: "lg",
  },
  {
    id: "people",
    onPhone: false,
    header: "People",
    cell: (b) => b.people,
    csv: (b) => b.people,
    align: "right",
    // Below xl it's under Columns, so the list fits at 1280 with no sideways scroll.
    hideBelow: "xl",
  },
  {
    id: "active",
    onPhone: false,
    header: "Last active",
    cell: (b) => lastSeen(b.lastActiveAt),
    csv: (b) => b.lastActiveAt ?? "",
    hideBelow: "xl",
  },
  {
    id: "mrr",
    header: "Monthly",
    cell: (b) => formatNaira(b.mrrKobo),
    csv: (b) => b.mrrKobo / 100,
    align: "right",
  },
  {
    id: "trial",
    onPhone: false,
    header: "Trial ends",
    cell: (b) => (b.subscription?.status === "trialing" ? day(b.subscription.trialEndsAt) : ""),
    csv: (b) => (b.subscription?.status === "trialing" ? (b.subscription.trialEndsAt ?? "") : ""),
    defaultHidden: true,
  },
  {
    id: "joined",
    onPhone: false,
    header: "Joined",
    cell: (b) => day(b.createdAt),
    sortValue: (b) => b.createdAt ?? "",
    csv: (b) => b.createdAt ?? "",
    defaultHidden: true,
  },
  {
    id: "health",
    header: "Health",
    cell: (b) =>
      b.health.length ? (
        <span className="flex flex-wrap gap-1">
          {b.health.map((h) => (
            <Badge key={h} tone={h === "payment_failing" ? "warning" : "info"} dot>
              {HEALTH[h]}
            </Badge>
          ))}
        </span>
      ) : (
        <span className="text-fg-subtle">Fine</span>
      ),
    csv: (b) => b.health.map((h) => HEALTH[h]).join("; ") || "Fine",
  },
];

/** Rows a page. */
export const PAGE_SIZE = 50;

/**
 * Every business on Fowlex (plan step 7.2): views (All, Past due, On trial, At risk, Suspended)
 * with their counts, filters by plan and subscription status, search, the columns to show, and
 * CSV of what's listed. Read a page at a time from the server (7.12); the view, filters, search
 * and page live in the address.
 */
export function BusinessList() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const filters = React.useMemo(() => {
    const f: Record<string, string> = {};
    for (const k of ["view", "plan", "status"]) {
      const v = params.get(k);
      if (v && !(k === "view" && v === "all")) f[k] = v;
    }
    return f;
  }, [params]);
  const q = params.get("q")?.trim() ?? "";
  const page = Math.max(1, Math.floor(Number(params.get("page"))) || 1);
  // The order the whole list is sorted by, on the server: a column the database can order.
  const sort = (DIRECTORY_SORTABLE as readonly string[]).includes(params.get("sort") ?? "") ? params.get("sort")! : "";
  const dir = sort && params.get("dir") === "desc" ? "desc" : sort ? "asc" : "";
  const order = React.useMemo((): Record<string, string> => (sort ? { sort, dir } : {}), [sort, dir]);
  const asked = new URLSearchParams({ ...filters, ...(q && { q }), ...order }).toString();
  const key = new URLSearchParams({
    ...filters,
    ...(q && { q }),
    ...order,
    ...(page > 1 && { page: String(page) }),
    size: String(PAGE_SIZE),
  }).toString();
  const [listing, setListing] = React.useState<{ key: string; data: Listing } | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [search, setSearch] = React.useState(q);

  React.useEffect(() => {
    let live = true;
    authRequest<Listing>(`/api/businesses?${key}`, "GET")
      .then((data) => {
        if (!live) return;
        setListing({ key, data });
        setFailure(null);
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [key]);

  // Filters, the search and the page, in the address; a new view, filter or search starts at page 1.
  const apply = React.useCallback(
    (next: Record<string, string | undefined>) => {
      const query = new URLSearchParams(Object.entries(next).filter((e): e is [string, string] => !!e[1]));
      const s = query.toString();
      router.replace(s ? `${path}?${s}` : path, { scroll: false });
    },
    [router, path],
  );
  const go = React.useCallback(
    (next: Record<string, string | undefined>) => apply({ ...filters, ...(q && { q }), ...order, ...next }),
    [apply, filters, q, order],
  );
  React.useEffect(() => {
    if (search.trim() === q) return;
    const t = setTimeout(() => go({ q: search.trim() || undefined }), 300);
    return () => clearTimeout(t);
  }, [search, q, go]);

  const data = listing?.data;
  const stale = !!listing && listing.key !== key;
  const counts = data?.counts;
  // The totals row is every business that matches, from the server, not the page shown.
  const columns = React.useMemo(
    () =>
      COLUMNS.map((c): Column<BusinessRow> =>
        c.id === "mrr" && data
          ? { ...c, total: () => formatNaira(data.totals.mrrKobo), totalCsv: () => data.totals.mrrKobo / 100 }
          : c,
      ),
    [data],
  );

  return (
    <div className="space-y-4">
      <SavedViews
        storageKey="businesses"
        current={filters}
        onApply={(f) => apply({ ...f, ...(q && { q }), ...order })}
        views={[
          { id: "all", label: "All", filters: {}, count: counts?.all },
          { id: "past_due", label: "Past due", filters: { view: "past_due" }, count: counts?.past_due },
          { id: "trialing", label: "On trial", filters: { view: "trialing" }, count: counts?.trialing },
          { id: "at_risk", label: "At risk", filters: { view: "at_risk" }, count: counts?.at_risk },
          { id: "suspended", label: "Suspended", filters: { view: "suspended" }, count: counts?.suspended },
        ]}
      />
      {failure && <FormAlert title={failure.message} />}
      {data ? (
        <div className={cn("space-y-3", stale && "opacity-60 transition-opacity")} aria-busy={stale}>
          <DataTable
            label="Businesses"
            rows={data.businesses}
            columns={columns}
            getRowId={(b) => b.id}
            search={false}
            rowLabel={(b) => `Open ${b.name}`}
            onRowClick={(b) => router.push(`/businesses/${b.id}`)}
            filtered={Object.keys(filters).length > 0 || !!q}
            pageSize={PAGE_SIZE}
            csv={{ filename: "fowlex-businesses" }}
            server={{
              sort: sort ? { id: sort, dir: dir === "desc" ? "desc" : "asc" } : undefined,
              sortable: DIRECTORY_SORTABLE,
              onSort: (next) => go({ sort: next?.id, dir: next?.dir === "desc" ? "desc" : undefined }),
              csvHref: `/api/businesses/export${asked ? `?${asked}` : ""}`,
            }}
            toolbar={
              <>
                <label className="relative block min-w-0 flex-1 sm:max-w-xs">
                  <span className="sr-only">Search businesses</span>
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by name, owner or email"
                    className="focus-ring h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm"
                  />
                </label>
                <FilterMenu
                  label="Plan"
                  value={filters.plan ?? ""}
                  options={data.plans.map((p) => ({ value: p, label: p }))}
                  onChange={(plan) => go({ plan })}
                />
                <FilterMenu
                  label="Subscription"
                  value={(filters.status ?? "") as SubscriptionStatus | ""}
                  options={SUBSCRIPTION_STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] }))}
                  onChange={(status) => go({ status })}
                />
              </>
            }
          />
          <ServerPager
            page={data.page}
            size={data.size}
            total={data.total}
            onPage={(p) => go({ page: p > 1 ? String(p) : undefined })}
          />
        </div>
      ) : (
        !failure && <TableSkeleton rows={8} columns={6} />
      )}
    </div>
  );
}

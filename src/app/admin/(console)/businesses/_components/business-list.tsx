"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { FormAlert } from "@/components/auth";
import { FilterMenu } from "@/components/kit/filter-menu";
import { TableSkeleton } from "@/components/kit/skeletons";
import { type Column, DataTable } from "@/components/tables/data-table";
import { SavedViews } from "@/components/tables/saved-views";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { STATUS_LABELS, SUBSCRIPTION_STATUSES, type SubscriptionStatus } from "@/lib/billing/status";
import { formatNaira } from "@/lib/money";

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
type Listing = { businesses: BusinessRow[]; counts: Record<Views, number>; plans: string[] };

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
    sortValue: (b) => b.owner?.name ?? "",
    csv: (b) => (b.owner ? `${b.owner.name} <${b.owner.email}>` : ""),
    defaultHidden: true,
  },
  {
    id: "plan",
    header: "Plan",
    cell: (b) => b.plan?.name ?? <span className="text-fg-subtle">None</span>,
    sortValue: (b) => b.plan?.name ?? "",
    csv: (b) => b.plan?.name ?? "",
    hideBelow: "md",
  },
  {
    id: "status",
    header: "Status",
    cell: (b) => (
      <span className="flex flex-wrap gap-1">
        {b.status !== "active" && <Badge tone="danger">{b.status === "suspended" ? "Suspended" : "Closed"}</Badge>}
        {b.subscription ? (
          <Badge tone={SUB_TONES[b.subscription.status]}>
            {b.subscription.paused ? "Paused" : STATUS_LABELS[b.subscription.status]}
          </Badge>
        ) : (
          <Badge>No subscription</Badge>
        )}
      </span>
    ),
    sortValue: (b) => b.subscription?.status ?? "",
    csv: (b) => [b.status, b.subscription?.status ?? "none"].join(" / "),
  },
  {
    id: "farms",
    onPhone: false,
    header: "Farms",
    cell: (b) => b.farms,
    sortValue: (b) => b.farms,
    csv: (b) => b.farms,
    align: "right",
    hideBelow: "lg",
  },
  {
    id: "people",
    onPhone: false,
    header: "People",
    cell: (b) => b.people,
    sortValue: (b) => b.people,
    csv: (b) => b.people,
    align: "right",
    hideBelow: "lg",
  },
  {
    id: "active",
    onPhone: false,
    header: "Last active",
    cell: (b) => lastSeen(b.lastActiveAt),
    sortValue: (b) => b.lastActiveAt ?? "",
    csv: (b) => b.lastActiveAt ?? "",
    hideBelow: "md",
  },
  {
    id: "mrr",
    header: "Monthly",
    cell: (b) => formatNaira(b.mrrKobo),
    sortValue: (b) => b.mrrKobo,
    csv: (b) => b.mrrKobo / 100,
    align: "right",
    total: (rows) => formatNaira(rows.reduce((s, r) => s + r.mrrKobo, 0)),
    totalCsv: (rows) => rows.reduce((s, r) => s + r.mrrKobo, 0) / 100,
  },
  {
    id: "trial",
    onPhone: false,
    header: "Trial ends",
    cell: (b) => (b.subscription?.status === "trialing" ? day(b.subscription.trialEndsAt) : ""),
    sortValue: (b) => (b.subscription?.status === "trialing" ? (b.subscription.trialEndsAt ?? "") : ""),
    csv: (b) => (b.subscription?.status === "trialing" ? (b.subscription.trialEndsAt ?? "") : ""),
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
    sortValue: (b) => b.health.length,
    csv: (b) => b.health.map((h) => HEALTH[h]).join("; ") || "Fine",
  },
];

/**
 * Every business on Fowlex (plan step 7.2): views (All, Past due, On trial, At risk, Suspended)
 * with their counts, filters by plan and subscription status, search, the columns to show, and
 * CSV of exactly what's listed. The view and filters live in the address.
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
  const key = new URLSearchParams(filters).toString();
  const [listing, setListing] = React.useState<{ key: string; data: Listing } | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);

  React.useEffect(() => {
    let live = true;
    authRequest<Listing>(`/api/businesses${key ? `?${key}` : ""}`, "GET")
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

  const apply = (next: Record<string, string>) => {
    const query = new URLSearchParams(Object.entries(next).filter(([, v]) => v));
    const s = query.toString();
    router.replace(s ? `${path}?${s}` : path, { scroll: false });
  };
  const data = listing?.data;
  const counts = data?.counts;

  return (
    <div className="space-y-4">
      <SavedViews
        storageKey="businesses"
        current={filters}
        onApply={apply}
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
        <DataTable
          label="Businesses"
          rows={data.businesses}
          columns={COLUMNS}
          getRowId={(b) => b.id}
          searchPlaceholder="Search by name, owner or email"
          rowLabel={(b) => `Open ${b.name}`}
          onRowClick={(b) => router.push(`/businesses/${b.id}`)}
          filtered={Object.keys(filters).length > 0}
          csv={{ filename: "fowlex-businesses" }}
          initialSort={{ id: "name", dir: "asc" }}
          toolbar={
            <>
              <FilterMenu
                label="Plan"
                value={filters.plan ?? ""}
                options={data.plans.map((p) => ({ value: p, label: p }))}
                onChange={(plan) => apply({ ...filters, plan })}
              />
              <FilterMenu
                label="Subscription"
                value={(filters.status ?? "") as SubscriptionStatus | ""}
                options={SUBSCRIPTION_STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] }))}
                onChange={(status) => apply({ ...filters, status })}
              />
            </>
          }
        />
      ) : (
        !failure && <TableSkeleton rows={8} columns={6} />
      )}
    </div>
  );
}

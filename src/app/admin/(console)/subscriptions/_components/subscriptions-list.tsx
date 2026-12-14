"use client";

import * as React from "react";
import Link from "next/link";
import { Repeat } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { EmptyState, PageHeader, Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { STATUS_LABELS, type SubscriptionStatus } from "@/lib/billing/status";
import { formatNaira } from "@/lib/money";

export type SubscriptionRowData = {
  businessId: string;
  business: string;
  plan: string;
  status: SubscriptionStatus;
  interval: "monthly" | "yearly";
  farms: number;
  mrrKobo: number;
  nextChargeAt: string | null;
  currentPeriodEnd: string | null;
  paused: boolean;
  cancelAtPeriodEnd: boolean;
};

type Listing = { rows: SubscriptionRowData[]; mrrKobo: number; counts: Record<string, number> };

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" }).format(new Date(iso));
const money = (kobo: number) => formatNaira(kobo).replace(/\.00$/, "");
const FILTERS: { value: string; label: string }[] = [
  { value: "", label: "All" },
  { value: "active", label: STATUS_LABELS.active },
  { value: "trialing", label: STATUS_LABELS.trialing },
  { value: "past_due", label: STATUS_LABELS.past_due },
  { value: "grace", label: STATUS_LABELS.grace },
  { value: "read_only", label: STATUS_LABELS.read_only },
  { value: "cancelled", label: STATUS_LABELS.cancelled },
  { value: "paused", label: "Paused" },
];
const TONES: Record<SubscriptionStatus, "success" | "info" | "warning" | "danger" | "neutral"> = {
  trialing: "info",
  active: "success",
  past_due: "warning",
  grace: "warning",
  read_only: "danger",
  cancelled: "neutral",
};

/**
 * Every subscription across businesses: the monthly revenue they bring (before VAT; a year's price
 * spread over twelve; trials, paused, read-only and cancelled bring none), filters by status, a
 * search by name, and each business's plan, status and next charge. Changes are made on the
 * business's page.
 */
export function SubscriptionsList() {
  const [status, setStatus] = React.useState("");
  const [q, setQ] = React.useState("");
  const [listing, setListing] = React.useState<Listing | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);

  React.useEffect(() => {
    let live = true;
    const query = new URLSearchParams({ ...(status && { status }), ...(q.trim() && { q: q.trim() }) }).toString();
    authRequest<Listing>(`/api/subscriptions${query ? `?${query}` : ""}`, "GET")
      .then((r) => live && setListing(r))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [status, q]);

  return (
    <>
      <PageHeader
        title="Subscriptions"
        description="Who pays for what, and when they renew. Change one on its business's page."
      />
      {failure && <FormAlert title={failure.message} />}
      <div className="mb-4 grid gap-3 sm:grid-cols-[auto_1fr] sm:items-end">
        <div className="rounded-xl border border-line bg-surface px-4 py-3">
          <p className="text-xs text-fg-subtle">Monthly revenue, before VAT</p>
          <p className="num text-xl font-bold text-fg-heading">{listing ? money(listing.mrrKobo) : "…"}</p>
        </div>
        <label className="text-sm font-semibold text-fg">
          Search
          <Input className="mt-1" placeholder="A business's name" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      <nav aria-label="Status" className="mb-4 flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={status === f.value}
            onClick={() => setStatus(f.value)}
            className={
              status === f.value
                ? "focus-ring rounded-full bg-brand-solid px-3 py-1 text-xs font-semibold text-brand-ink"
                : "focus-ring rounded-full border border-line bg-surface px-3 py-1 text-xs font-semibold text-fg-muted hover:text-fg"
            }
          >
            {f.label}
            {listing && f.value && listing.counts[f.value] ? ` · ${listing.counts[f.value]}` : ""}
          </button>
        ))}
      </nav>
      {listing === null ? (
        !failure && <p className="text-sm text-fg-muted">Loading subscriptions…</p>
      ) : listing.rows.length === 0 ? (
        <EmptyState
          icon={<Repeat />}
          title="No subscriptions here"
          description="Try another status, or another name."
        />
      ) : (
        <Panel label="Subscriptions" flush>
          <ul className="divide-y divide-line">
            {listing.rows.map((r) => (
              <li key={r.businessId} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/businesses/${r.businessId}`}
                    className="focus-ring rounded font-semibold text-brand-fg hover:underline"
                  >
                    {r.business || "A business"}
                  </Link>
                  <p className="text-xs text-fg-subtle">
                    {r.plan}, {r.interval}, {r.farms} farm{r.farms === 1 ? "" : "s"}
                  </p>
                </div>
                <span className="flex flex-wrap gap-1.5">
                  <Badge tone={TONES[r.status]}>{STATUS_LABELS[r.status]}</Badge>
                  {r.paused && <Badge tone="neutral">Paused</Badge>}
                  {r.cancelAtPeriodEnd && <Badge tone="neutral">Ends with its period</Badge>}
                </span>
                <span className="text-fg-muted">
                  {r.nextChargeAt ? `Next charge ${when(r.nextChargeAt)}` : "No charge due"}
                </span>
                <span className="num w-28 text-right font-semibold text-fg">{money(r.mrrKobo)} / mo</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

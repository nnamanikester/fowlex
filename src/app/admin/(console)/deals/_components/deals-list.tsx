"use client";

import * as React from "react";
import Link from "next/link";
import { Handshake } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { EmptyState, PageHeader, Panel } from "@/components/kit";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { dealText, type PriceDeal } from "@/lib/billing/price";

export type DealInForce = PriceDeal & {
  id: string;
  startsAt: string;
  endsAt: string | null;
  reason: string;
  byName: string;
  business: { id: string; name: string };
};

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" }).format(new Date(iso));

/**
 * Every deal in force, across businesses, soonest to end first: what it is, until when, why and
 * who agreed it. A deal is agreed or ended on the business's own page.
 */
export function DealsList() {
  const [deals, setDeals] = React.useState<DealInForce[] | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  React.useEffect(() => {
    let live = true;
    authRequest<{ deals: DealInForce[] }>("/api/deals", "GET")
      .then((r) => live && setDeals(r.deals))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, []);
  return (
    <>
      <PageHeader
        title="Deals"
        description="Prices agreed with one business. Agree or end one on the business's page."
      />
      {failure && <FormAlert title={failure.message} />}
      {deals === null ? (
        !failure && <p className="text-sm text-fg-muted">Loading deals…</p>
      ) : deals.length === 0 ? (
        <EmptyState
          icon={<Handshake />}
          title="No deals in force"
          description="Every business pays its plan's price."
        />
      ) : (
        <Panel label="Deals in force" flush>
          <ul className="divide-y divide-line">
            {deals.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <Link
                    href={`/businesses/${d.business.id}`}
                    className="focus-ring rounded text-sm font-semibold text-brand-fg hover:underline"
                  >
                    {d.business.name || "A business"}
                  </Link>
                  <p className="text-xs text-fg-subtle">
                    Agreed by {d.byName || "Fowlex"}: “{d.reason}”
                  </p>
                </div>
                <span className="text-sm text-fg">{dealText(d)}</span>
                <span className="text-sm text-fg-muted">{d.endsAt ? `Until ${when(d.endsAt)}` : "Until changed"}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CreditCard } from "lucide-react";

import { limitNudge, Plans, UsageMeters } from "../plans";
import { FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { authRequest } from "@/lib/auth/client";
import { dealText } from "@/lib/billing/price";
import { STATUS_LABELS } from "@/lib/billing/status";
import { type FeatureKey } from "@/lib/plans/features";
import { cn } from "@/lib/utils";

import { AddCard } from "./add-card";
import { Cancel } from "./cancel";
import { PAID_NOTES, TONES, day, money } from "./helpers";
import { Includes } from "./includes";
import { Item } from "./item";
import { PaymentDue } from "./payment-due";
import { Payments } from "./payments";
import { Pending } from "./pending";
import { PriceTable } from "./price-table";
import { type BillingPageData } from "./types";

/**
 * The owner's billing page: where the business's subscription stands (plan, status, next charge,
 * card on file, deal and when it ends) and how much of its plan it uses; then the plans side by
 * side, the one that fits it best recommended, each with what it adds and one clear action, and a
 * confirm step with the price (priceOf, the same function checkout charges with) and what's due
 * today. Their payments are listed last.
 */
export function BillingPage({ data, feature = null }: { data: BillingPageData; feature?: FeatureKey | null }) {
  const router = useRouter();
  const [returned, setReturned] = React.useState<keyof typeof PAID_NOTES | null>(null);

  // Back from Paystack with a reference: checked with Paystack, once.
  React.useEffect(() => {
    const reference = new URLSearchParams(window.location.search).get("reference");
    if (!reference) return;
    let live = true;
    authRequest<{ status: string }>("/api/billing/verify", "POST", { reference })
      .then(({ status }) => {
        if (!live) return;
        setReturned(status === "success" || status === "failed" ? status : "pending");
        window.history.replaceState(null, "", window.location.pathname);
        if (status === "success") router.refresh();
      })
      .catch(() => live && setReturned("pending"));
    return () => {
      live = false;
    };
  }, [router]);

  const sub = data.subscription;
  return (
    <div className="space-y-6">
      {returned && (
        <p
          role="status"
          className={cn(
            "rounded-lg border px-4 py-3 text-sm",
            PAID_NOTES[returned].tone === "success" && "border-success-line bg-success-subtle text-success-fg",
            PAID_NOTES[returned].tone === "info" && "border-info-line bg-info-subtle text-info-fg",
            PAID_NOTES[returned].tone === "warning" && "border-warning-line bg-warning-subtle text-warning-fg",
          )}
        >
          {PAID_NOTES[returned].text}
        </p>
      )}
      {data.readOnly && (
        <FormAlert title="Fowlex is read-only for your business until the subscription is paid. Everything you recorded is here, and comes back as soon as it's paid." />
      )}
      {sub && (sub.status === "past_due" || sub.status === "grace") && <PaymentDue sub={sub} />}
      <Panel
        label="Your subscription"
        title={data.plan && (sub || data.onPlan) ? `Your plan: ${data.plan.name}` : "Your plan"}
        description={sub ? undefined : "No subscription yet: everything is open to you."}
        flush
      >
        {sub && (
          <dl className="grid gap-4 px-5 py-4 sm:grid-cols-4">
            <Item label="Status">
              <Badge tone={TONES[sub.status]}>{STATUS_LABELS[sub.status]}</Badge>
            </Item>
            <Item label={sub.status === "trialing" ? "Trial ends" : sub.cancelAtPeriodEnd ? "Ends" : "Renews"}>
              {sub.status === "trialing"
                ? sub.trialEndsAt
                  ? day(sub.trialEndsAt)
                  : "Starts when a card is added"
                : sub.currentPeriodEnd
                  ? day(sub.currentPeriodEnd)
                  : "—"}
            </Item>
            <Item label="Next charge">
              {sub.nextChargeAt && data.price
                ? `${money(data.price.total)} on ${day(sub.nextChargeAt)}`
                : sub.nextChargeAt
                  ? day(sub.nextChargeAt)
                  : "None"}
            </Item>
            <Item label="Card on file">
              {sub.card ? (
                <span className="inline-flex items-center gap-1.5">
                  <CreditCard className="size-4 text-fg-subtle" aria-hidden />
                  {sub.card.brand} ending {sub.card.last4}
                </span>
              ) : (
                "None"
              )}
            </Item>
          </dl>
        )}
        {sub && !sub.card && <AddCard waiting={!!sub.trialAwaitingCard} />}
        {data.deal && (
          <p className="border-t border-line px-5 py-3 text-sm text-fg">
            <span className="font-semibold">Your deal: {dealText(data.deal)}</span>
            <span className="text-fg-muted">
              {data.deal.endsAt ? `, until ${day(data.deal.endsAt)}.` : ", until changed."}
            </span>
          </p>
        )}
        {data.price && <PriceTable price={data.price} caption="What you pay now" />}
        {data.pending && <Pending pending={data.pending} />}
        <Includes data={data} />
        <UsageMeters
          usage={data.usage ?? []}
          nudge={limitNudge(data, feature)}
          plan={data.plans.find((p) => p.key === data.plan?.key) ?? null}
        />
      </Panel>
      <Plans data={data} feature={feature} />
      {data.payments.length > 0 && <Payments payments={data.payments} invoices={data.invoices ?? []} />}
      {sub && (sub.status === "active" || sub.status === "trialing") && <Cancel sub={sub} />}
    </div>
  );
}

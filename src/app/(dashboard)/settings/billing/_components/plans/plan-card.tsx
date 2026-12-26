"use client";

import { Check, Sparkles } from "lucide-react";

import type { BillingPageData, PlanChoiceData } from "../billing-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type Price } from "@/lib/billing/price";
import { addsOver, unitsOf } from "@/lib/billing/recommend";
import type { Interval } from "@/lib/billing/status";
import { FEATURES, type FeatureKey, LIMITS, type LimitKey } from "@/lib/plans/features";
import { cn } from "@/lib/utils";

import { money, sellsFarms } from "./helpers";

export function PlanCard({
  plan,
  data,
  interval,
  current,
  price,
  monthly,
  recommended,
  unlocks,
  onChoose,
  onFarms,
}: {
  plan: PlanChoiceData;
  data: BillingPageData;
  interval: Interval;
  current: PlanChoiceData | null;
  price: Price;
  monthly: Price;
  recommended: string | null;
  unlocks: FeatureKey | null;
  onChoose: () => void;
  onFarms: () => void;
}) {
  const sub = data.subscription;
  const isCurrent = !!current && plan.key === current.key;
  // A trial that's over, or waiting for its card, only reads: its own plan is there to pay for.
  const running = (sub?.status === "active" || sub?.status === "trialing") && !data.readOnly;
  const higher = !current || plan.monthlyKobo > current.monthlyKobo;
  const adds = addsOver(plan, current);
  const covered = price.afterDeal === 0 && price.base > 0;

  let action: { label: string; variant: "primary" | "secondary" | "link"; disabled?: boolean };
  if (isCurrent && sub && interval !== sub.interval) {
    const yearSaves = monthly.afterDeal * 12 - price.afterDeal;
    action =
      interval === "yearly"
        ? {
            label: yearSaves > 0 ? `Switch to yearly — save ${money(yearSaves)}` : "Switch to yearly",
            variant: "primary",
          }
        : { label: "Switch to monthly", variant: "secondary" };
  } else if (isCurrent && (running || !sub))
    action = { label: "Your current plan", variant: "secondary", disabled: true };
  else if (isCurrent) action = { label: `Pay for ${plan.name}`, variant: "primary" };
  else if (!current) action = { label: `Choose ${plan.name}`, variant: recommended ? "primary" : "secondary" };
  else if (higher) action = { label: `Upgrade to ${plan.name}`, variant: recommended ? "primary" : "secondary" };
  else action = { label: "Downgrade", variant: "link" };

  return (
    <li
      aria-label={plan.name}
      className={cn(
        "flex flex-col rounded-xl border bg-surface p-4",
        recommended ? "border-brand shadow-card ring-1 ring-brand" : isCurrent ? "border-line-strong" : "border-line",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-bold text-fg-heading">{plan.name}</h3>
        {isCurrent && <Badge tone="neutral">Your plan</Badge>}
        {recommended && (
          <Badge tone="info">
            <Sparkles className="mr-1 inline size-3" aria-hidden />
            Recommended
          </Badge>
        )}
        {unlocks && <Badge tone="info">Unlocks {FEATURES[unlocks].label}</Badge>}
      </div>
      {recommended && <p className="mt-1 text-sm text-brand-fg">{recommended}</p>}
      <p className="mt-3">
        <span className="num text-2xl font-bold text-fg-heading">{money(price.base)}</span>
        <span className="text-sm text-fg-muted"> / {interval === "yearly" ? "year" : "month"}</span>
        {price.vatRate > 0 && <span className="block text-xs text-fg-subtle">+ VAT</span>}
      </p>
      {covered ? (
        <p className="mt-1 text-sm font-semibold text-success-fg">Covered by your deal — ₦0</p>
      ) : (
        price.discount !== 0 && (
          <p className="mt-1 text-sm font-semibold text-success-fg">{money(price.afterDeal)} with your deal</p>
        )
      )}
      <p className="mt-1 text-xs text-fg-subtle">
        {plan.farmsIncluded == null
          ? "Any number of farms"
          : `${unitsOf("farms", Math.max(plan.farmsIncluded, price.farms))} included${sellsFarms(plan) ? `, ${money(plan.extraFarmKobo!)} a month for each one more` : ""}`}
      </p>
      <div className="mt-3 flex-1 text-sm">
        {current && higher && !isCurrent ? (
          <>
            <p className="text-fg-muted">Everything in {current.name}, plus:</p>
            <ul className="mt-1.5 space-y-1">
              {adds.features.map((f) => (
                <li key={f} className="flex items-start gap-2 text-fg">
                  <Check className="mt-0.5 size-4 shrink-0 text-success-fg" aria-hidden /> {FEATURES[f].label}
                </li>
              ))}
              {adds.limits.map((l) => (
                <li key={l.key} className="flex items-start gap-2 text-fg">
                  <Check className="mt-0.5 size-4 shrink-0 text-success-fg" aria-hidden />
                  {l.to == null
                    ? `No limit on ${LIMITS[l.key as LimitKey].label.toLowerCase()}`
                    : `${LIMITS[l.key as LimitKey].label}: up to ${l.to}`}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-fg-muted">{plan.description}</p>
        )}
      </div>
      <div className="mt-4 flex flex-col gap-2">
        <Button
          variant={action.variant}
          size={action.variant === "link" ? "sm" : "md"}
          disabled={action.disabled}
          onClick={onChoose}
          fullWidth={action.variant !== "link"}
        >
          {action.label}
        </Button>
        {isCurrent && running && action.disabled && sellsFarms(plan) && (
          <Button variant="ghost" size="sm" onClick={onFarms}>
            Change farms
          </Button>
        )}
      </div>
    </li>
  );
}

"use client";

import * as React from "react";
import { BellRing, Check, CreditCard, Sparkles } from "lucide-react";

import { Stagger } from "@/components/onboarding/motion";
import { Segmented } from "@/components/ui/segmented";
import type { PriceSettings } from "@/lib/billing/price";
import { actionFor, nairaText, planLines, priceText } from "@/lib/onboarding/plans";
import type { SignupInterval } from "@/lib/onboarding/rules";
import type { PublicPlan } from "@/lib/plans/service";
import { cn } from "@/lib/utils";

/**
 * The plans to choose from at sign-up: monthly or yearly (a year shows what it saves), each plan a
 * card with its price, three plain lines of what it includes and its trial, the one that fits
 * marked "Best for you". Under the cards, what happens next, honestly: what's free, when we
 * remind, and when the first payment is taken.
 */
export function PlanPicker({
  plans,
  chosen,
  onChoose,
  interval,
  onInterval,
  best,
  vat,
  farms = 1,
}: {
  plans: PublicPlan[];
  chosen: string | null;
  onChoose: (key: string) => void;
  interval: SignupInterval;
  onInterval: (interval: SignupInterval) => void;
  best: { key: string; why: string } | null;
  vat: PriceSettings;
  /** The farms they said they run: each plan is priced for them. */
  farms?: number;
}) {
  const saving = Math.max(0, ...plans.map((p) => p.yearlySavingPercent));
  const plan = plans.find((p) => p.key === chosen) ?? null;
  return (
    <div className="space-y-5">
      <Segmented
        label="How often to pay"
        value={interval}
        onChange={onInterval}
        options={[
          { value: "monthly", label: "Monthly" },
          { value: "yearly", label: saving ? `Yearly, save ${saving}%` : "Yearly" },
        ]}
        className="w-full [&>button]:flex-1"
      />
      <Stagger className="space-y-3" role="radiogroup" aria-label="Plans" from={4}>
        {[...plans]
          .sort((a, b) => Number(b.key === best?.key) - Number(a.key === best?.key))
          .map((p) => {
            const selected = p.key === chosen;
            const price = priceText(p, interval, vat, farms);
            const isBest = best?.key === p.key;
            return (
              <button
                key={p.key}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onChoose(p.key)}
                className={cn(
                  "focus-ring relative w-full rounded-2xl border-2 p-5 text-left transition-colors",
                  selected ? "border-brand bg-brand-subtle/60" : "border-line bg-surface hover:border-line-strong",
                )}
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0 space-y-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-xl font-bold text-fg-heading">{p.name}</span>
                      {isBest && (
                        <span
                          style={{ "--ob-glow": "rgb(var(--brand))" } as React.CSSProperties}
                          className="ob-glow inline-flex items-center gap-1 rounded-full bg-brand px-2.5 py-0.5 text-xs font-bold text-white dark:text-charcoal"
                        >
                          <Sparkles className="size-3" aria-hidden />
                          Best for you
                        </span>
                      )}
                    </span>
                    <span className="block">
                      <span className="num text-2xl font-extrabold tracking-tight text-fg-heading">{price.amount}</span>{" "}
                      <span className="text-[15px] text-fg-muted">
                        {price.per}
                        {price.farms && `, ${price.farms}`}
                      </span>
                      {price.vat && <span className="block text-xs text-fg-subtle">+ VAT</span>}
                    </span>
                  </span>
                  <span
                    aria-hidden
                    className={cn(
                      "mt-1 grid size-6 shrink-0 place-items-center rounded-full border-2",
                      selected
                        ? "border-brand bg-brand text-white dark:text-charcoal"
                        : "border-line-strong bg-surface",
                    )}
                  >
                    {selected && <span className="size-2 rounded-full bg-current" />}
                  </span>
                </span>
                {isBest && <span className="mt-1.5 block text-[15px] font-medium text-brand-fg">{best.why}</span>}
                <span className="mt-3 block space-y-2">
                  {planLines(p, plans, interval).map((line) => (
                    <span key={line} className="flex items-start gap-2.5 text-[15px] leading-6 text-fg">
                      <Check className="mt-1 size-4 shrink-0 text-success-fg" strokeWidth={2.5} aria-hidden />
                      {line}
                    </span>
                  ))}
                  <span className="flex items-start gap-2.5 text-[15px] leading-6 font-semibold text-fg">
                    <Check className="mt-1 size-4 shrink-0 text-success-fg" strokeWidth={2.5} aria-hidden />
                    {p.trial ? `${p.trial.days} days free to try` : "Pay to start: no free trial"}
                  </span>
                </span>
              </button>
            );
          })}
      </Stagger>
      {plan && <WhatHappens plan={plan} interval={interval} vat={vat} farms={farms} />}
    </div>
  );
}

/** What choosing the plan sets going: the trial's days and its first payment, or paying now. */
function WhatHappens({
  plan,
  interval,
  vat,
  farms,
}: {
  plan: PublicPlan;
  interval: SignupInterval;
  vat: PriceSettings;
  farms: number;
}) {
  const action = actionFor(plan, interval, vat, farms);
  const per = interval === "yearly" ? "a year" : "a month";
  const steps =
    action.kind === "pay"
      ? [
          {
            icon: CreditCard,
            title: "Today",
            body: `Pay ${nairaText(action.total)} by card or bank transfer, VAT included.`,
          },
          {
            icon: BellRing,
            title: "Every renewal",
            body: `We email you before each payment. Cancel any time in Billing.`,
          },
        ]
      : [
          {
            icon: Sparkles,
            title: "Today",
            body:
              action.kind === "card"
                ? `Everything open, free. We check your card with ₦50 and give it straight back.`
                : "Everything open, free. No card needed.",
          },
          {
            icon: BellRing,
            title: "Before it ends",
            body: "We remind you by email a week, three days and a day before.",
          },
          {
            icon: CreditCard,
            title: `Day ${action.days}`,
            body: `${nairaText(action.total)} ${per} starts, VAT included, unless you cancel.`,
          },
        ];
  return (
    <ol className="space-y-3 rounded-2xl bg-surface-subtle p-5" aria-label="What happens next">
      {steps.map(({ icon: Icon, title, body }) => (
        <li key={title} className="flex items-start gap-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface text-brand-fg">
            <Icon className="size-4" aria-hidden />
          </span>
          <span className="text-[15px] leading-6">
            <span className="block font-semibold text-fg">{title}</span>
            <span className="text-fg-muted">{body}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

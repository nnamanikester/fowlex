"use client";

import * as React from "react";

import type { BillingPageData, PlanChoiceData } from "../billing-page";
import { Panel } from "@/components/kit";
import { Segmented } from "@/components/ui/segmented";
import { priceOf } from "@/lib/billing/price";
import { planUnlocking, recommend } from "@/lib/billing/recommend";
import type { Interval } from "@/lib/billing/status";
import { type FeatureKey } from "@/lib/plans/features";

import { Confirm } from "./confirm";
import { currentPlanKey, sellsFarms } from "./helpers";
import { PlanCard } from "./plan-card";

// ——— The plans, side by side ———

export type Choice = { plan: PlanChoiceData; interval: Interval };

/**
 * The plans as cards, cheapest first, for monthly or yearly: the business's own marked "Your plan",
 * the one that fits it best "Recommended" (with why, from its own use), each with its price and
 * what it adds over the plan it's on, and one clear action. Choosing one opens the confirm step.
 */
export function Plans({ data, feature }: { data: BillingPageData; feature: FeatureKey | null }) {
  const sub = data.subscription;
  const currentKey = currentPlanKey(data);
  const current = data.plans.find((p) => p.key === currentKey) ?? null;
  const [interval, setPeriod] = React.useState<Interval>(sub?.interval ?? "monthly");
  const [chosen, setChosen] = React.useState<Choice | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  const confirmRef = React.useRef<HTMLDivElement>(null);

  const ladder = [...data.plans].sort((a, b) => a.monthlyKobo - b.monthlyKobo);
  const usage = data.usage ?? [];
  const has = data.features ?? [];
  const rec = recommend({ plans: ladder, current: currentKey, usage, feature, has });
  const unlocking = planUnlocking(ladder, currentKey, feature, has);
  const farmsFor = (p: PlanChoiceData) =>
    p.key === currentKey
      ? (sub?.farmsPaidFor ?? 1)
      : sellsFarms(p)
        ? Math.max(p.farmsIncluded!, data.activeFarms)
        : (p.farmsIncluded ?? 1);
  const priceFor = (p: PlanChoiceData, i: Interval, farms = farmsFor(p)) =>
    priceOf({ plan: p, interval: i, farms, deal: data.deal, settings: data.settings });
  const saving = Math.max(
    0,
    ...ladder.filter((p) => p.monthlyKobo > 0).map((p) => Math.round((1 - p.yearlyKobo / (p.monthlyKobo * 12)) * 100)),
  );

  const choose = (choice: Choice) => {
    setDone(null);
    setChosen(choice);
    requestAnimationFrame(() => confirmRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }));
  };

  return (
    <Panel
      label="Plans"
      title="Plans"
      description="Pay monthly, or yearly for less. Pay by card or bank transfer, on Paystack."
      flush
    >
      <div className="px-4 pt-4 sm:px-5">
        <Segmented
          label="How often you pay"
          size="sm"
          value={interval}
          onChange={(v) => {
            setPeriod(v);
            setChosen(null);
          }}
          options={[
            { value: "monthly", label: "Monthly" },
            { value: "yearly", label: saving > 0 ? `Yearly, save ${saving}%` : "Yearly" },
          ]}
        />
      </div>
      {done && (
        <p
          role="status"
          className="mx-4 mt-4 rounded-lg border sm:mx-5 border-success-line bg-success-subtle px-4 py-3 text-sm text-success-fg"
        >
          {done}
        </p>
      )}
      <ul aria-label="Plans to choose from" className="grid gap-3 p-3 sm:gap-4 sm:p-5 md:grid-cols-2 xl:grid-cols-3">
        {ladder.map((plan) => (
          <PlanCard
            key={plan.key}
            plan={plan}
            data={data}
            interval={interval}
            current={current}
            price={priceFor(plan, interval)}
            monthly={priceFor(plan, "monthly")}
            recommended={rec?.key === plan.key ? rec.reason : null}
            unlocks={unlocking?.key === plan.key && rec?.key !== plan.key ? feature : null}
            onChoose={() => choose({ plan, interval })}
            onFarms={() => choose({ plan, interval })}
          />
        ))}
      </ul>
      <div ref={confirmRef}>
        {chosen && (
          <Confirm
            key={`${chosen.plan.key}-${chosen.interval}`}
            data={data}
            choice={chosen}
            current={current}
            startFarms={farmsFor(chosen.plan)}
            priceFor={priceFor}
            onBack={() => setChosen(null)}
            onDone={(note) => {
              setChosen(null);
              setDone(note);
            }}
          />
        )}
      </div>
    </Panel>
  );
}

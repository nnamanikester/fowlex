import Link from "next/link";
import { Check, Minus } from "lucide-react";

import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { formatNaira } from "@/lib/money";
import { FEATURE_KEYS, FEATURES, type FeatureKey, LIMIT_KEYS, LIMITS, type Limits } from "@/lib/plans/features";

export type YourPlanProps = {
  plan: { name: string; monthlyKobo: number; yearlyKobo: number; description: string } | null;
  features: FeatureKey[];
  /** Features added for this business on top of its plan: included, like the rest. */
  extras: FeatureKey[];
  limits: Limits;
};

const limitText = (n: number | null) => (n == null ? "Unlimited" : n.toLocaleString("en-NG"));

/**
 * The business's plan, read-only: its name and price, what it includes (anything Fowlex added
 * for the business shows as included too), and its limits. Choosing and paying is on Billing.
 */
export function YourPlan({ plan, features, extras, limits }: YourPlanProps) {
  return (
    <div className="space-y-6">
      <Panel
        label="Your plan"
        title={plan ? `Your plan: ${plan.name}` : "Your plan"}
        description={
          plan
            ? plan.monthlyKobo > 0
              ? `${formatNaira(plan.monthlyKobo)} a month, or ${formatNaira(plan.yearlyKobo)} a year. ${plan.description}`
              : plan.description
            : "Everything Fowlex does is open to you."
        }
      >
        <ul className="grid gap-x-6 gap-y-3 px-5 py-4 sm:grid-cols-2">
          {FEATURE_KEYS.map((key) => {
            const included = features.includes(key);
            return (
              <li key={key} className="flex items-start gap-3">
                <span
                  className={
                    included
                      ? "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-success-subtle text-success-fg"
                      : "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-surface-muted text-fg-subtle"
                  }
                  aria-hidden
                >
                  {included ? <Check className="size-3.5" /> : <Minus className="size-3.5" />}
                </span>
                <span className="min-w-0 space-y-0.5">
                  <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
                    {FEATURES[key].label}
                    <span className="sr-only">{included ? ": included" : ": not in your plan"}</span>
                    {extras.includes(key) && <Badge tone="info">Included</Badge>}
                  </span>
                  <span className="block text-xs text-fg-subtle">{FEATURES[key].description}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </Panel>
      <Panel label="Limits" title="Limits">
        <dl className="grid gap-4 px-5 py-4 sm:grid-cols-4">
          {LIMIT_KEYS.map((key) => (
            <div key={key}>
              <dt className="text-xs text-fg-subtle">{LIMITS[key].label}</dt>
              <dd className="num text-lg font-bold text-fg-heading">{limitText(limits[key])}</dd>
            </div>
          ))}
        </dl>
      </Panel>
      <p className="text-sm text-fg-muted">
        To change your plan, or pay for it,{" "}
        <Link href="/settings/billing" className="font-semibold text-brand-fg hover:underline">
          go to Billing
        </Link>
        .
      </p>
    </div>
  );
}

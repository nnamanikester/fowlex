// Safe for the browser: data only.

import { type PriceSettings, priceOf } from "@/lib/billing/price";
import { addsOver, type LadderPlan } from "@/lib/billing/recommend";
import { actionFor, farmsLine, nairaText } from "@/lib/onboarding/plans";
import { FEATURE_KEYS, FEATURES, type FeatureKey } from "@/lib/plans/features";
import type { PublicPlan } from "@/lib/plans/service";
import { type SignUpInterval, signUpUrl } from "@/lib/site/links";

export const INTERVALS: SignUpInterval[] = ["monthly", "yearly"];

/** One plan at one interval, as its card on /pricing shows it. */
export type PlanPrice = {
  /** Before VAT, as the billing page and sign-up show it: "₦25,000". */
  amount: string;
  per: "a month" | "a year";
  /** What's charged, VAT included (priceOf's total, in kobo), and in words. */
  totalKobo: number;
  total: string;
  vat: boolean;
  /** Its button: the words sign-up's button will say, and sign-up with this plan and interval chosen. */
  action: string;
  href: string;
};

export type PlanCard = {
  key: string;
  name: string;
  /** Who it's for, in a line (the launch plans'), else null: the console's description stands alone. */
  audience: string | null;
  description: string;
  recommended: boolean;
  /** Yearly against twelve months: "2 months free" or "Save 17%", or null when there's no saving. */
  yearlySaving: string | null;
  trial: string | null;
  prices: Record<SignUpInterval, PlanPrice>;
  /** Farms (per interval: the extra-farm price follows it), team, houses and batches, plainly. */
  farms: Record<SignUpInterval, string>;
  limits: string[];
  /** The plan below it on the ladder ("Everything in Starter, plus"), and what this one adds. */
  below: string | null;
  adds: string[];
};

/** Who each launch plan is for: the reader finds themselves before they read the price. */
const AUDIENCES: Record<string, string> = {
  starter: "For one farm getting its records in order.",
  growth: "For farms that sell on credit, get paid online and pay a team.",
  pro: "For businesses with many farms, layers or a hatchery.",
};

const ladder = (plans: PublicPlan[]) => [...plans].sort((a, b) => a.monthlyKobo - b.monthlyKobo);

const many = (n: number | null, one: string, plural: string, all: string) =>
  n == null ? all : n === 1 ? `1 ${one}` : `Up to ${n.toLocaleString("en-NG")} ${plural}`;

/** "2 months free" when the year costs a whole number of months less than twelve, else "Save 17%". */
function savingOf(plan: PublicPlan) {
  if (!plan.monthlyKobo || plan.yearlyKobo >= plan.monthlyKobo * 12) return null;
  const free = 12 - plan.yearlyKobo / plan.monthlyKobo;
  if (Number.isInteger(free)) return `${free} month${free === 1 ? "" : "s"} free`;
  return `Save ${plan.yearlySavingPercent || Math.round((1 - plan.yearlyKobo / (plan.monthlyKobo * 12)) * 100)}%`;
}

/**
 * The public plans as /pricing shows them, cheapest first: each priced by priceOf at one farm (what
 * checkout charges, VAT as Fowlex charges it), what its button does (sign-up's own words), and what
 * it adds over the plan below it, from the feature catalog so it can't drift from what the app allows.
 */
export function planCards(plans: PublicPlan[], vat: PriceSettings): PlanCard[] {
  const sorted = ladder(plans);
  return sorted.map((plan, i) => {
    const below = sorted[i - 1] ?? null;
    const added = addsOver(plan as LadderPlan, (below as LadderPlan | null) ?? null);
    const price = (interval: SignUpInterval): PlanPrice => {
      const p = priceOf({ plan, interval, farms: plan.farmsIncluded ?? 1, settings: vat });
      return {
        amount: nairaText(p.base),
        per: interval === "yearly" ? "a year" : "a month",
        totalKobo: p.total,
        total: nairaText(p.total),
        vat: p.vatRate > 0,
        action: actionFor(plan, interval, vat).label,
        href: signUpUrl({ plan: plan.key, interval }),
      };
    };
    return {
      key: plan.key,
      name: plan.name,
      audience: AUDIENCES[plan.key] ?? null,
      description: plan.description,
      recommended: plan.isDefault,
      yearlySaving: savingOf(plan),
      trial: plan.trial?.days
        ? `${plan.trial.days} days free${plan.trial.cardNeeded ? ", with a card to start" : ", no card needed"}`
        : null,
      prices: { monthly: price("monthly"), yearly: price("yearly") },
      farms: { monthly: farmsLine(plan, "monthly"), yearly: farmsLine(plan, "yearly") },
      limits: [
        many(plan.limits.team, "person on your team", "people on your team", "Your whole team"),
        many(plan.limits.houses, "house", "houses", "As many houses as you have"),
        many(plan.limits.active_batches, "batch at a time", "batches at a time", "As many batches as you run"),
      ],
      below: below?.name ?? null,
      // In the catalog's order, so every card lists them alike whatever order the console ticked them.
      adds: FEATURE_KEYS.filter((f) => added.features.includes(f)).map((f) => FEATURES[f].label),
    };
  });
}

/**
 * Which public plans include every one of `features`, in words: "In every plan", "On Growth and
 * Pro", or null when none does (or there are no plans), so a page never names a plan that lacks it.
 */
export function plansWith(plans: PublicPlan[], features: FeatureKey[]): string | null {
  if (!plans.length) return null;
  const sorted = ladder(plans);
  const having = sorted.filter((p) => features.every((f) => p.features.includes(f)));
  if (!having.length) return null;
  if (having.length === sorted.length) return "In every plan";
  const names = having.map((p) => p.name);
  return `On ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`}`;
}

export type CompareRow = { label: string; values: (string | boolean)[] };

/**
 * Every plan side by side, cheapest first, from the plans themselves: the limits in words, then
 * each switchable feature as yes or no (the core ones are in every plan, said once).
 */
export function compareRows(plans: PublicPlan[], vat: PriceSettings) {
  const sorted = ladder(plans);
  const many = (n: number | null, all: string) => (n == null ? all : n.toLocaleString("en-NG"));
  const limits: CompareRow[] = [
    {
      label: "Farms included",
      values: sorted.map((p) => (p.farmsIncluded == null ? "As many as you run" : String(p.farmsIncluded))),
    },
    {
      label: "Each farm more, a month",
      values: sorted.map((p) =>
        p.farmsIncluded == null || p.extraFarmKobo == null
          ? false
          : nairaText(priceOf({ plan: p, interval: "monthly", farms: p.farmsIncluded + 1, settings: vat }).extraFarms),
      ),
    },
    { label: "People on your team", values: sorted.map((p) => many(p.limits.team, "No limit")) },
    { label: "Houses", values: sorted.map((p) => many(p.limits.houses, "No limit")) },
    { label: "Batches at a time", values: sorted.map((p) => many(p.limits.active_batches, "No limit")) },
    { label: "Free trial", values: sorted.map((p) => (p.trial?.days ? `${p.trial.days} days` : false)) },
  ];
  const switchable = FEATURE_KEYS.filter((k) => !FEATURES[k].core && sorted.some((p) => p.features.includes(k)));
  const features: CompareRow[] = [
    { label: "Batches, daily log, stock, sales, invoices, expenses and reports", values: sorted.map(() => true) },
    ...switchable.map((k) => ({ label: FEATURES[k].label, values: sorted.map((p) => p.features.includes(k)) })),
  ];
  return { plans: sorted.map((p) => ({ key: p.key, name: p.name })), limits, features };
}

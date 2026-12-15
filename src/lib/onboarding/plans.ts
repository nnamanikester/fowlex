// Safe for the browser: no model or database imports here.

import { FARMS_IN, type FarmBand, type Keep, type SignupInterval } from "./rules";
import { type PriceSettings, priceOf } from "@/lib/billing/price";
import { addsOver, type LadderPlan } from "@/lib/billing/recommend";
import { FEATURES, type FeatureKey } from "@/lib/plans/features";
import type { PublicPlan } from "@/lib/plans/service";
import { formatNaira } from "@/lib/money";

/**
 * Choosing a plan at sign-up (6.2): the plans as the database has them (publicPlans), the one that
 * fits what someone said they keep and how many farms they run, what each includes in a few plain
 * lines, and what its button does: a free trial where the plan has one, paying where it doesn't.
 */

/** What a sign-up's answers need of a plan: the parts for what they keep, and room for their farms. */
export function needsOf({ keeps, farms }: { keeps: Keep[]; farms: FarmBand | null }) {
  const features: FeatureKey[] = [];
  if (keeps.includes("layers")) features.push("layers");
  if (keeps.includes("hatchery")) features.push("hatchery");
  return { features, farms: farms ? FARMS_IN[farms] : 1 };
}

const ladder = <P extends Pick<PublicPlan, "monthlyKobo">>(plans: P[]) =>
  [...plans].sort((a, b) => a.monthlyKobo - b.monthlyKobo);

const fits = (plan: Pick<PublicPlan, "features" | "limits">, needs: ReturnType<typeof needsOf>) =>
  needs.features.every((f) => plan.features.includes(f)) &&
  (plan.limits.farms == null || plan.limits.farms >= needs.farms);

/**
 * The plan that fits a sign-up best, and why in a line: the cheapest with the parts for what they
 * keep and room for their farms; failing that, the biggest. The same ladder the billing page
 * recommends from (src/lib/billing/recommend.ts), read from the start.
 */
export function bestFor(plans: PublicPlan[], answers: { keeps: Keep[]; farms: FarmBand | null }) {
  if (!plans.length) return null;
  const needs = needsOf(answers);
  const sorted = ladder(plans);
  const plan = sorted.find((p) => fits(p, needs)) ?? sorted.at(-1)!;
  const kept = [
    needs.features.includes("layers") && "layers",
    needs.features.includes("hatchery") && "hatchery",
  ].filter(Boolean);
  const why =
    needs.farms > 1
      ? `Room for your ${needs.farms === 6 ? "farms" : `${needs.farms} farms`}${kept.length ? ` and your ${kept.join(" and ")}` : ""}.`
      : kept.length
        ? `Has everything for your ${kept.join(" and ")}.`
        : "Everything a farm needs to start.";
  return { key: plan.key, why };
}

const count = (n: number | null, one: string, many: string, unlimited: string) =>
  n == null ? unlimited : n === 1 ? `1 ${one}` : `Up to ${n.toLocaleString("en-NG")} ${many}`;

/**
 * The farms a plan is priced for, for someone with `farms`: all of them when it sells farms beyond
 * those it includes, else just the ones it includes (it can't hold more).
 */
export function farmsFor(plan: Pick<PublicPlan, "farmsIncluded" | "extraFarmKobo">, farms: number) {
  if (plan.farmsIncluded == null) return 1;
  return plan.extraFarmKobo == null ? plan.farmsIncluded : Math.max(plan.farmsIncluded, farms);
}

const per = (interval: SignupInterval) => (interval === "yearly" ? "a year" : "a month");

/**
 * The plan's farms in words, from what it includes and what each one more costs (worked out by
 * priceOf for the interval, as checkout charges it): "2 farms included, then ₦20,000 a month for
 * each one more".
 */
export function farmsLine(plan: PublicPlan, interval: SignupInterval) {
  if (plan.farmsIncluded == null) return "As many farms as you run";
  const included = plan.farmsIncluded === 1 ? "1 farm" : `${plan.farmsIncluded.toLocaleString("en-NG")} farms`;
  if (plan.extraFarmKobo == null) return plan.farmsIncluded === 1 ? "1 farm" : `Up to ${included}`;
  const each = priceOf({
    plan,
    interval,
    farms: plan.farmsIncluded + 1,
    settings: { vatOn: false, vatRate: 0 },
  }).extraFarms;
  return `${included} included, then ${naira(each)} ${per(interval)} for each one more`;
}

/** What a plan includes, in three or four plain lines: farms, team, and what it adds below it. */
export function planLines(plan: PublicPlan, plans: PublicPlan[], interval: SignupInterval = "monthly") {
  const below = ladder(plans)
    .filter((p) => p.monthlyKobo < plan.monthlyKobo)
    .at(-1);
  const lines = [
    farmsLine(plan, interval),
    count(plan.limits.team, "person on your team", "people on your team", "Your whole team"),
  ];
  const adds = addsOver(plan as LadderPlan, (below as LadderPlan | undefined) ?? null).features;
  if (adds.length) {
    const names = adds.slice(0, 3).map((f) => FEATURES[f].label);
    lines.push(`${below ? `Everything in ${below.name}, plus ` : ""}${names.join(", ")}`);
  } else lines.push("Batches, daily log, stock, sales, invoices and expenses");
  return lines;
}

/** "₦25,000" with no kobo when there are none. */
const naira = (kobo: number) => (kobo % 100 ? formatNaira(kobo) : formatNaira(kobo).replace(/\.00$/, ""));

/**
 * What a plan costs at sign-up for one interval and the farms they said they run, VAT as Fowlex
 * charges it: the same priceOf checkout charges.
 */
export function signupPrice(plan: PublicPlan, interval: SignupInterval, vat: PriceSettings, farms = 1) {
  return priceOf({ plan, interval, farms: farmsFor(plan, farms), settings: vat });
}

export type PlanAction =
  | { kind: "trial"; label: string; days: number; total: number }
  | { kind: "card"; label: string; days: number; total: number }
  | { kind: "pay"; label: string; total: number };

/**
 * What choosing the plan does, and its button's words: a free trial (no card), a trial that starts
 * once a card is checked (₦50, given back), or paying now where the plan has no trial.
 */
export function actionFor(plan: PublicPlan, interval: SignupInterval, vat: PriceSettings, farms = 1): PlanAction {
  const total = signupPrice(plan, interval, vat, farms).total;
  if (plan.trial && plan.trial.days > 0)
    return plan.trial.cardNeeded
      ? { kind: "card", label: `Add my card and start ${plan.trial.days} days free`, days: plan.trial.days, total }
      : { kind: "trial", label: `Start my ${plan.trial.days}-day free trial`, days: plan.trial.days, total };
  return { kind: "pay", label: `Pay ${naira(total)}`, total };
}

/**
 * The price as a card shows it, as the billing page does: before VAT ("+ VAT" beneath when it's
 * charged), for the farms they run ("₦80,000 a month, for 3 farms"). What's taken, VAT included,
 * is on the button and in what happens next.
 */
export function priceText(plan: PublicPlan, interval: SignupInterval, vat: PriceSettings, farms = 1) {
  const price = signupPrice(plan, interval, vat, farms);
  return {
    amount: naira(price.base),
    per: per(interval),
    farms: price.extraFarmCount ? `for ${price.farms} farms` : null,
    vat: price.vatRate > 0,
  };
}

export { naira as nairaText };

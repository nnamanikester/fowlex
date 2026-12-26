"use client";

import type { BillingPageData, PlanChoiceData } from "../billing-page";
import { recommend, unitsOf, type Usage, usageLevel } from "@/lib/billing/recommend";
import { formatNaira } from "@/lib/money";
import { type FeatureKey, type LimitKey } from "@/lib/plans/features";

export const day = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" }).format(new Date(iso));
export const money = (kobo: number) => formatNaira(kobo).replace(/\.00$/, "");

/** Whether a plan bills farms beyond those it includes (and so has a farms stepper). */
export const sellsFarms = (p: Pick<PlanChoiceData, "extraFarmKobo" | "farmsIncluded">) =>
  p.extraFarmKobo != null && p.farmsIncluded != null;

// ——— Usage against the plan's limits ———

/** A limit in a few words: "unlimited", "15 people", "40". */
export const limitText = (key: LimitKey, n: number | null) =>
  n == null ? "unlimited" : key === "team" ? unitsOf("team", n) : n.toLocaleString("en-NG");

/**
 * How much of a limit is used: "3 of 5"; farms against those the plan includes when it sells
 * more ("1 of 5 included", the price of each one more beneath); "6 · unlimited" with no limit.
 */
export function usageText(u: Usage, plan: Pick<PlanChoiceData, "farmsIncluded" | "extraFarmKobo"> | null) {
  if (u.limit != null) return `${u.used} of ${u.limit}`;
  if (u.key === "farms" && plan?.farmsIncluded != null)
    return `${u.used} of ${plan.farmsIncluded} included${
      plan.extraFarmKobo != null ? ` · + ${money(plan.extraFarmKobo)} each more` : ""
    }`;
  return `${u.used} · unlimited`;
}

/** The nudge under the meters: the recommendation's reason, when it's about a limit. */
export function limitNudge(data: BillingPageData, feature: FeatureKey | null) {
  const usage = data.usage ?? [];
  if (!usage.some((u) => usageLevel(u) !== "ok")) return null;
  const rec = recommend({ plans: data.plans, current: currentPlanKey(data), usage, feature, has: data.features ?? [] });
  return rec && !rec.unlocks && !rec.reason.startsWith("The next step") ? rec.reason : null;
}

/** The plan the business is on: its subscription's, or Business.planId's; null when it has none yet. */
export const currentPlanKey = (data: BillingPageData) =>
  data.plan && (data.subscription || data.onPlan) ? data.plan.key : null;

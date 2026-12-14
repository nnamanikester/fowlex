/**
 * Which plan the billing page recommends to a business, and why, from its own situation. Kept free
 * of server imports: the billing page works it out as it draws the plans.
 *
 * In order: a limit it has hit or is close to (the first plan up with room), a locked feature it
 * opened (the first plan up that includes it: `?feature=` from the upgrade sheet), otherwise the
 * next plan up. Nothing is recommended to a business on the top plan, or with no plan yet.
 */
import { FEATURES, type FeatureKey, LIMIT_KEYS, type LimitKey, type Limits } from "@/lib/plans/features";

export type Usage = { key: LimitKey; used: number; limit: number | null };

export type LadderPlan = { key: string; name: string; monthlyKobo: number; features: FeatureKey[]; limits: Limits };

export type Recommendation = { key: string; reason: string; unlocks: FeatureKey | null };

/** From this share of a limit on, it's "near". */
export const NEAR_SHARE = 0.8;

const UNITS: Record<LimitKey, [string, string]> = {
  farms: ["farm", "farms"],
  team: ["person", "people"],
  houses: ["house", "houses"],
  active_batches: ["active batch", "active batches"],
};
export const unitsOf = (key: LimitKey, n: number) => `${n.toLocaleString("en-NG")} ${UNITS[key][n === 1 ? 0 : 1]}`;

/** Where a business stands against one limit: within it, near it, or at (or over) it. */
export function usageLevel(u: Usage): "ok" | "near" | "at" {
  if (u.limit == null) return "ok";
  if (u.used >= u.limit) return "at";
  return u.used >= Math.ceil(u.limit * NEAR_SHARE) ? "near" : "ok";
}

/** The plans above `current`, cheapest first (all of them when there's no current plan). */
export function plansAbove<P extends LadderPlan>(plans: P[], current: string | null): P[] {
  const ladder = [...plans].sort((a, b) => a.monthlyKobo - b.monthlyKobo);
  const own = ladder.find((p) => p.key === current);
  if (!current) return ladder;
  if (!own) return [];
  return ladder.filter((p) => p.key !== own.key && p.monthlyKobo > own.monthlyKobo);
}

/**
 * The first plan up from `current` that includes `feature`; null when the business has it already
 * (its plan, or `has`: what it may use, with anything Fowlex added), or no plan up does.
 */
export function planUnlocking<P extends LadderPlan>(
  plans: P[],
  current: string | null,
  feature: FeatureKey | null,
  has: FeatureKey[] = [],
) {
  if (!feature || !FEATURES[feature] || has.includes(feature)) return null;
  if (plans.find((p) => p.key === current)?.features.includes(feature)) return null;
  return plansAbove(plans, current).find((p) => p.features.includes(feature)) ?? null;
}

export function recommend({
  plans,
  current,
  usage,
  feature = null,
  has = [],
}: {
  plans: LadderPlan[];
  current: string | null;
  usage: Usage[];
  feature?: FeatureKey | null;
  /** What the business may use now (its plan, with anything Fowlex added). */
  has?: FeatureKey[];
}): Recommendation | null {
  if (!current) return null;
  const own = plans.find((p) => p.key === current);
  // Only a plan up that gives it something it lacks: never a downgrade, never more of the same.
  const above = plansAbove(plans, current).filter((p) => {
    const adds = addsOver(p, own ?? null);
    return adds.features.some((f) => !has.includes(f)) || adds.limits.length > 0;
  });
  if (!above.length) return null;

  const pressing = usage
    .filter((u) => usageLevel(u) !== "ok")
    .sort((a, b) => (usageLevel(a) === "at" ? 0 : 1) - (usageLevel(b) === "at" ? 0 : 1));
  for (const u of pressing) {
    const room = above.find((p) => p.limits[u.key] == null || p.limits[u.key]! > u.used);
    if (!room) continue;
    const reason =
      usageLevel(u) === "at"
        ? `You've reached your plan's ${unitsOf(u.key, u.limit!)}. ${room.name} has room for more.`
        : `You're using ${u.used} of ${unitsOf(u.key, u.limit!)}. ${room.name} has room to grow.`;
    return { key: room.key, reason, unlocks: null };
  }

  const unlocking = planUnlocking(plans, current, feature, has);
  if (unlocking) return { key: unlocking.key, reason: `Unlocks ${FEATURES[feature!].label}.`, unlocks: feature };

  return { key: above[0].key, reason: `The next step up from ${own!.name}.`, unlocks: null };
}

/** What `plan` adds over `base`: its features `base` lacks, and the limits it raises. */
export function addsOver(plan: LadderPlan, base: LadderPlan | null) {
  const have = new Set(base?.features ?? []);
  const features = plan.features.filter((f) => FEATURES[f] && !FEATURES[f].core && !have.has(f));
  const limits = base
    ? LIMIT_KEYS.filter((k) => {
        const from = base.limits[k] ?? null;
        const to = plan.limits[k] ?? null;
        return from != null && (to == null || to > from);
      }).map((key) => ({ key, to: plan.limits[key] ?? null }))
    : [];
  return { features, limits };
}

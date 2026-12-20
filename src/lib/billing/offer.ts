import "server-only";

import { billingOverview, type PlanChoice } from "./checkout";
import type { PriceDeal } from "./price";
import type { Usage } from "./recommend";
import type { Interval, ReadOnlyReason } from "./status";
import { readOnlyReasonNow } from "./subscriptions";
import type { FeatureKey } from "@/lib/plans/features";

/**
 * What the read-only modal shows (src/components/read-only): why the business only reads, and the
 * plans as the billing page offers them, priced the same way (priceOf, on the client) with the
 * business's deal, so the one recommend() picks can be marked. Nothing about its payments or its
 * card: everyone on the business sees this, and only owners can pay.
 */
export type ReadOnlyOffer = {
  reason: ReadOnlyReason;
  plans: PlanChoice[];
  /** The plan it's on (its key), or null when it has none yet. */
  current: string | null;
  interval: Interval;
  farmsPaidFor: number;
  activeFarms: number;
  deal: PriceDeal | null;
  settings: { vatOn: boolean; vatRate: number };
  usage: Usage[];
  features: FeatureKey[];
};

/** The offer for a business that only reads now; null when it doesn't. */
export async function readOnlyOffer(businessId: string): Promise<ReadOnlyOffer | null> {
  const reason = await readOnlyReasonNow(businessId);
  if (!reason) return null;
  const data = await billingOverview(businessId);
  const sub = data.subscription;
  return {
    reason,
    plans: data.plans,
    current: data.plan && (sub || data.onPlan) ? data.plan.key : null,
    interval: sub?.interval ?? "monthly",
    farmsPaidFor: sub?.farmsPaidFor ?? 1,
    activeFarms: data.activeFarms,
    deal: data.deal,
    settings: data.settings,
    usage: data.usage,
    features: data.features,
  };
}

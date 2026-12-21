import "server-only";

import { cacheLife, cacheTag, revalidateTag } from "next/cache";

import { platformSettings } from "@/lib/billing/platform";
import { publicPlans } from "@/lib/plans/service";

/** The tag the pricing page's plans are cached under. */
export const PRICING_TAG = "site-pricing";

/**
 * What /pricing shows: the public plans as the console has them (publicPlans, so a paused feature
 * isn't offered) and VAT as Fowlex charges it. Cached for a few minutes, and dropped at once when
 * the console saves a plan, the VAT or a feature switch (pricingChanged).
 */
export async function pricingPlans() {
  "use cache";
  cacheTag(PRICING_TAG);
  cacheLife("minutes");
  const [plans, settings] = await Promise.all([publicPlans(), platformSettings()]);
  return { plans, vat: { vatOn: settings.vatOn, vatRate: settings.vatRate } };
}

/**
 * The plans, the VAT or a feature switch changed in the console: the pricing page reads them
 * afresh on its next visit. Outside a request (a script, a test) there's no cache to drop.
 */
export function pricingChanged() {
  try {
    revalidateTag(PRICING_TAG, { expire: 0 });
    return true;
  } catch {
    return false;
  }
}

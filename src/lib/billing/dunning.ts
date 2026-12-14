import "server-only";

import { moveSubscription } from "./subscriptions";

/**
 * What happens when charging a business's saved card fails (a renewal, or a trial's end): the
 * seam the retries build on (plan step 4.7). For now the subscription is past_due, and isn't
 * charged again on its own: nothing is retried, and the business keeps working.
 *
 * 4.7 extends this: retry on a schedule (each retry with its own reference, `sub_<id>_<yyyymmdd>_r<n>`,
 * so none charges twice), tell the owner, then grace (PlatformSettings.graceDays), then read_only.
 */
export async function onChargeFailed(businessId: unknown, { now = new Date() }: { now?: Date; reason?: string } = {}) {
  return moveSubscription(businessId, "past_due", { nextChargeAt: null }, { now });
}

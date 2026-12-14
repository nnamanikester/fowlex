import "server-only";

import { chargeDue } from "./charge";
import { sendDealEndingNotices } from "./deals";
import { moveSubscription } from "./subscriptions";
import { endTrials, sendTrialReminders } from "./trials";
import { connectDb } from "@/lib/db";
import { appOrigin } from "@/lib/emails/send";
import { asPlatform, inBusiness } from "@/lib/tenancy/context";
import { SubscriptionModel } from "@/models/subscription";

/**
 * Renewals due now: each active subscription whose period has ended is charged for the next one
 * (chargeDue: its saved card, with the period's own reference, at the price priceOf gives at this
 * moment, on the plan it moves to at renewal if one is set), or, set to stop at the period's end,
 * is cancelled. One business's trouble is logged and never stops the rest. Returns how many were
 * renewed (paid, or nothing to pay).
 */
export async function renewDue(now = new Date()) {
  const due = await asPlatform(async () => {
    await connectDb();
    return SubscriptionModel.find(
      { status: "active", currentPeriodEnd: { $lte: now } },
      { businessId: 1, cancelAtPeriodEnd: 1 },
    ).lean();
  });
  let renewed = 0;
  for (const sub of due)
    await inBusiness(sub.businessId, async () => {
      if (sub.cancelAtPeriodEnd) {
        await moveSubscription(sub.businessId, "cancelled", { cancelledAt: now, nextChargeAt: null }, { now });
        return;
      }
      if ((await chargeDue(sub.businessId, "renewal", now)) === "success") renewed++;
    }).catch((error) => console.error("[billing] renewing", String(sub.businessId), error));
  return renewed;
}

/**
 * The daily billing job (src/app/api/cron/billing): trials that ended (charged, or read-only),
 * renewals due, then the reminders: trials ending in 7, 3 or 1 days, and deals ending within a
 * week. Safe to run again the same day: nothing is charged or sent twice.
 */
export async function runBilling(now = new Date(), origin = appOrigin()) {
  const trialsEnded = await endTrials(now, origin);
  const renewed = await renewDue(now);
  const trialReminders = await sendTrialReminders(now, origin);
  const dealNotices = await sendDealEndingNotices(now, origin);
  return { trialsEnded, renewed, trialReminders, dealNotices };
}

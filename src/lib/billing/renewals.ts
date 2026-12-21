import "server-only";

import { chargeDue } from "./charge";
import { refreshHealth } from "@/lib/admin/businesses";
import { takeMetricSnapshot } from "@/lib/admin/snapshots";
import { withoutSuspended } from "@/lib/businesses/standing";
import { sendDealEndingNotices } from "./deals";
import { runDunning } from "./dunning";
import { catchUpExpenses } from "./expense";
import { noteJobFailure } from "@/lib/tenancy/jobs";
import { catchUpInvoices } from "./invoices";
import { scheduleDeletions } from "./retention";
import { moveSubscription, subscriptionOf } from "./subscriptions";
import { endTrials, sendTrialReminders } from "./trials";
import { connectDb } from "@/lib/db";
import { appOrigin } from "@/lib/emails/send";
import { asPlatform, inBusiness } from "@/lib/tenancy/context";
import { postBillingPayments } from "@/lib/wallets/billing";
import { SubscriptionModel } from "@/models/subscription";

/**
 * Renewals due now: each active subscription whose period has ended is charged for the next one
 * (chargeDue: its saved card, with the period's own reference, at the price priceOf gives at this
 * moment, on the plan it moves to at renewal if one is set), or, set to stop at the period's end,
 * is cancelled. One business's trouble is logged and never stops the rest. Returns how many were
 * renewed (paid, or nothing to pay).
 */
export async function renewDue(now = new Date(), origin = appOrigin()) {
  const due = await asPlatform(async () => {
    await connectDb();
    return SubscriptionModel.find(
      // A paused one isn't renewed: it keeps working, uncharged, until it's resumed.
      { status: "active", currentPeriodEnd: { $lte: now }, pausedAt: null },
      { businessId: 1, cancelAtPeriodEnd: 1 },
    ).lean();
  });
  let renewed = 0;
  for (const sub of await withoutSuspended(due))
    await inBusiness(sub.businessId, async () => {
      if (sub.cancelAtPeriodEnd) {
        await moveSubscription(sub.businessId, "cancelled", { cancelledAt: now, nextChargeAt: null }, { now });
        return;
      }
      if ((await chargeDue(sub.businessId, "renewal", now, { origin })) === "success") renewed++;
    }).catch((error) => noteJobFailure(String(sub.businessId), error, "billing: renewing"));
  return renewed;
}

/**
 * A failed charge tried again (src/lib/billing/dunning.ts): the period it was for (a trial's end
 * or a renewal), with the retry's own reference.
 */
export async function retryCharge(businessId: unknown, attempt: number, now = new Date(), origin = appOrigin()) {
  const sub = await subscriptionOf(businessId);
  return chargeDue(businessId, sub?.trialEndsAt ? "trial_end" : "renewal", now, { retry: attempt, origin });
}

/**
 * The daily billing job (src/app/api/cron/billing): trials that ended (charged, or read-only),
 * renewals due, failed charges retried and grace days ended, then the reminders: trials ending in
 * 7, 3 or 1 days, and deals ending within a week; and any invoice not yet emailed. Safe to run again the same day: nothing is
 * charged or sent twice.
 */
export async function runBilling(now = new Date(), origin = appOrigin()) {
  const trialsEnded = await endTrials(now, origin);
  const renewed = await renewDue(now, origin);
  const { retried, readOnly } = await runDunning((id, attempt) => retryCharge(id, attempt, now, origin), now, origin);
  const trialReminders = await sendTrialReminders(now, origin);
  const dealNotices = await sendDealEndingNotices(now, origin);
  const expensesBooked = await catchUpExpenses();
  const invoicesSent = await catchUpInvoices(now, origin);
  const deletionsScheduled = await scheduleDeletions(now, origin);
  // Fowlex's income into the platform wallet: any paid subscription not posted yet.
  const posted = await postBillingPayments(now);
  // Every business's health for the console's Businesses list: its last charge, its use falling.
  const health = await refreshHealth(undefined, now);
  // How Fowlex stands today, for the console's dashboard (after the day's charges).
  const snapshot = await takeMetricSnapshot(now);
  return {
    trialsEnded,
    renewed,
    retried,
    readOnly,
    trialReminders,
    dealNotices,
    expensesBooked,
    invoicesSent,
    deletionsScheduled,
    posted,
    health,
    snapshot: snapshot.day,
  };
}

import "server-only";

import { Types } from "mongoose";

import { dealAt } from "./deals";
import { onChargeFailed } from "./dunning";
import { deliverInvoice } from "./invoices";
import { applyPaid, type PaymentDoc, pricedFields, recordVerified, type Settled } from "./payments";
import { chargeCard, verifyPayment } from "./paystack";
import { quoteFor } from "./quote";
import { type Interval, periodEnd } from "./status";
import { subscriptionOf } from "./subscriptions";
import { today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";

/**
 * The one reference for charging a business for the period starting `start`:
 * `sub_<businessId>_<yyyymmdd>` (the start's day in Lagos). Fowlex keeps it unique, and Paystack
 * refuses a reference it has seen, so however often the job runs, a period is charged once.
 */
export const periodReference = (businessId: unknown, start: Date) =>
  `sub_${String(businessId)}_${lagosToday(start).replaceAll("-", "")}`;

/** A retry's reference (src/lib/billing/dunning.ts): the period's, then `_r<n>` for the nth retry. */
export const retryReference = (businessId: unknown, start: Date, retry: number) =>
  `${periodReference(businessId, start)}_r${retry}`;

/**
 * Charges a business for its next period, now: at a renewal (`renewal`) or at a trial's end
 * (`trial_end`). The period starts where the last one (or the trial) ended. The plan is the one it
 * moves to at this renewal (Business.pendingPlanId, from a plan change "at renewal"), else its own,
 * priced by quoteFor at this moment (its deal then, VAT now).
 *
 * - Nothing to pay (a 100% deal): the period is recorded as paid, without Paystack.
 * - No card on file: it can't be charged (onChargeFailed).
 * - Otherwise the saved card is charged with the period's reference. Paid: the period moves on
 *   (applyPaid). Refused: onChargeFailed. Pending: the webhook settles it.
 *
 * Run twice for the same period, the second finds the first's payment and charges nothing:
 * success or failed as it was, or, if it's still waiting, checked with Paystack.
 *
 * A retry after a refusal (`retry`: 1 to 3, src/lib/billing/dunning.ts) charges the same period
 * with its own reference, `sub_<id>_<yyyymmdd>_r<n>`: each retry is charged once, too.
 */
export async function chargeDue(
  businessId: unknown,
  method: "renewal" | "trial_end",
  now = new Date(),
  { retry = 0, origin }: { retry?: number; origin?: string } = {},
): Promise<Settled | "none"> {
  await connectDb();
  const sub = await subscriptionOf(businessId);
  const start = method === "trial_end" ? sub?.trialEndsAt : sub?.currentPeriodEnd;
  if (!sub || !start) return "none";
  const reference = retry ? retryReference(businessId, start, retry) : periodReference(businessId, start);
  const seen = await BillingPaymentModel.findOne({ reference }).setOptions(ALL_BUSINESSES).lean<PaymentDoc>();
  if (seen) {
    if (seen.status !== "pending") return seen.status as Settled;
    return recordVerified(seen, await verifyPayment(reference), now);
  }

  const business = await BusinessModel.findOne({ _id: String(businessId) }, { pendingPlanId: 1 })
    .setOptions(ALL_BUSINESSES)
    .lean();
  // A change waiting for this renewal (src/lib/billing/changes.ts) takes effect with it.
  const planId = business?.pendingPlanId ?? sub.planId;
  const interval = (sub.pendingInterval ?? sub.interval) as Interval;
  const farms = sub.pendingFarms ?? sub.farmsPaidFor ?? 1;
  const [{ plan, price }, deal] = await Promise.all([
    quoteFor(businessId, { planId, interval, farms, at: now }),
    dealAt(businessId, now),
  ]);
  const fields = {
    businessId: sub.businessId,
    reference,
    kind: "subscription" as const,
    method,
    planId: new Types.ObjectId(plan.id),
    periodStart: start,
    periodEnd: periodEnd(start, interval),
    ...pricedFields(price, deal?.id ?? null),
  };

  if (price.total === 0) {
    const made = await withTransaction(async (session) => {
      const [made] = await BillingPaymentModel.create(
        [{ ...fields, status: "success" as const, channel: "deal", paidAt: now }],
        {
          session,
        },
      );
      await applyPaid(made.toObject() as PaymentDoc, null, now, session);
      return made;
    });
    await deliverInvoice(made._id, origin);
    return "success";
  }

  if (!sub.authorizationCode) {
    await BillingPaymentModel.create({ ...fields, status: "failed" as const, failure: "No card on file" });
    await onChargeFailed(businessId, {
      now,
      reason: "No card on file",
      attempt: retry,
      amountKobo: price.total,
      origin,
    });
    return "failed";
  }

  let payment: PaymentDoc;
  try {
    payment = (await BillingPaymentModel.create(fields)).toObject() as PaymentDoc;
  } catch (error) {
    // Another run made it a moment ago: that run charges it.
    if ((error as { code?: number }).code === 11000) return "pending";
    throw error;
  }
  const verified = await chargeCard({
    authorizationCode: sub.authorizationCode,
    email: sub.card?.email ?? "",
    amountKobo: price.total,
    reference,
    metadata: {
      purpose: "fowlex_subscription",
      businessId: String(businessId),
      plan: plan.key,
      interval,
      farms,
      period: lagosToday(start),
    },
  });
  const settled = await recordVerified(payment, verified, now);
  if (settled === "failed")
    await onChargeFailed(businessId, {
      now,
      reason: verified.message,
      attempt: retry,
      amountKobo: price.total,
      origin,
    });
  return settled;
}

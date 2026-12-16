import "server-only";

import { type ClientSession, Types } from "mongoose";

import { type PaymentDoc, type Settled, settleBillingPayment } from "./payments";
import { refundPayment } from "./paystack";
import { quoteFor } from "./quote";
import {
  INTERVALS,
  type Interval,
  isPastDue,
  periodEnd,
  SUBSCRIPTION_STATUSES,
  type SubscriptionStatus,
} from "./status";
import { moveSubscription, setSubscriptionPlan, subscriptionOf } from "./subscriptions";
import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { currentPlan } from "@/lib/plans/service";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { holdRefund, releaseRefund, settleRefund } from "@/lib/wallets/treasury";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { type Subscription, SubscriptionModel } from "@/models/subscription";

/**
 * Subscriptions in the console (plan step 4.12): the list across businesses with what each brings
 * in a month, and what staff change on one, each with a reason and in the admin audit log.
 *
 * - Plan, interval and farms (subscription.change): set as staff say, with no charge or proration
 *   now; the next renewal charges the new price (priceOf).
 * - Dates (subscription.change): a trial's end, or the next charge (the period's end moves with it).
 * - Free months (subscription.change): the period runs that many months longer, uncharged.
 * - Pause and resume (subscription.change): paused, no renewal is charged and the business keeps
 *   full use; the time paused is free. Resumed after its period's end, a new period starts then and
 *   is charged by the next daily run.
 * - Cancel (subscription.change): now (read-only at once) or at the period's end.
 * - Refund (refund.issue): part or all of a payment, through Paystack, once for each refund the
 *   console asks for (its key makes the reference), never more than was paid.
 *
 * Credit to spend on later payments is Phase 5's wallet; until then, free months.
 */

/** What a subscription brings in a month, before VAT: a year's price is spread over twelve. */
export const monthlyKobo = (afterDeal: number, interval: Interval) =>
  interval === "yearly" ? Math.round(afterDeal / 12) : afterDeal;

/** Statuses whose price counts in the monthly revenue: paying, or being chased to pay. */
const EARNING: SubscriptionStatus[] = ["active", "past_due", "grace"];

export type SubscriptionRow = {
  businessId: string;
  business: string;
  plan: string;
  status: SubscriptionStatus;
  interval: Interval;
  farms: number;
  mrrKobo: number;
  nextChargeAt: string | null;
  currentPeriodEnd: string | null;
  paused: boolean;
  cancelAtPeriodEnd: boolean;
};

/**
 * Every subscription, newest business first, narrowed to a `status` (or "paused") and a search on
 * the business's name; with the monthly revenue of those earning (not paused), and a count by
 * status.
 */
export async function listSubscriptions({ status = "", q = "" }: { status?: string; q?: string } = {}) {
  return asPlatform(async () => {
    await connectDb();
    const subs = await SubscriptionModel.find({}).sort({ createdAt: -1 }).lean();
    const names = new Map(
      (await BusinessModel.find({ _id: { $in: subs.map((s) => s.businessId) } }, { name: 1 }).lean()).map((b) => [
        String(b._id),
        b.name,
      ]),
    );
    const counts: Record<string, number> = { paused: 0 };
    for (const s of SUBSCRIPTION_STATUSES) counts[s] = 0;
    let mrrKobo = 0;
    const rows: SubscriptionRow[] = [];
    const words = q.trim().toLowerCase();
    for (const sub of subs) {
      const st = sub.status as SubscriptionStatus;
      const paused = !!sub.pausedAt;
      counts[st]++;
      // Past due counts grace too (isPastDue), as the dashboard and the Businesses view do.
      if (st === "grace") counts.past_due++;
      if (paused) counts.paused++;
      const interval = sub.interval as Interval;
      const quote = await quoteFor(sub.businessId, {
        planId: sub.planId,
        interval,
        farms: sub.farmsPaidFor ?? 1,
      }).catch(() => null);
      const monthly = quote ? monthlyKobo(quote.price.afterDeal, interval) : 0;
      const earning = EARNING.includes(st) && !paused;
      if (earning) mrrKobo += monthly;
      const name = names.get(String(sub.businessId)) ?? "";
      if (status && (status === "paused" ? !paused : status === "past_due" ? !isPastDue(st) : st !== status)) continue;
      if (words && !name.toLowerCase().includes(words)) continue;
      rows.push({
        businessId: String(sub.businessId),
        business: name,
        plan: quote?.plan.name ?? "",
        status: st,
        interval,
        farms: sub.farmsPaidFor ?? 1,
        mrrKobo: earning ? monthly : 0,
        nextChargeAt: sub.nextChargeAt ? sub.nextChargeAt.toISOString() : null,
        currentPeriodEnd: sub.currentPeriodEnd ? sub.currentPeriodEnd.toISOString() : null,
        paused,
        cancelAtPeriodEnd: !!sub.cancelAtPeriodEnd,
      });
    }
    return { rows, mrrKobo, counts };
  });
}

const reasonOf = (input: Record<string, unknown>) => {
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  return reason;
};

const futureDate = (value: unknown, field: string, now: Date) => {
  const date = new Date(String(value));
  if (value == null || value === "" || Number.isNaN(date.getTime()) || date <= now)
    throw new HttpError(400, "invalid", "Choose a day still to come.", field);
  return date;
};

type SubDoc = Subscription & { _id: Types.ObjectId };

const snapshot = (s: SubDoc) => ({
  planId: String(s.planId),
  interval: s.interval,
  farmsPaidFor: s.farmsPaidFor,
  status: s.status,
  trialEndsAt: s.trialEndsAt ? s.trialEndsAt.toISOString() : null,
  currentPeriodEnd: s.currentPeriodEnd ? s.currentPeriodEnd.toISOString() : null,
  nextChargeAt: s.nextChargeAt ? s.nextChargeAt.toISOString() : null,
  pausedAt: s.pausedAt ? s.pausedAt.toISOString() : null,
  cancelAtPeriodEnd: !!s.cancelAtPeriodEnd,
});

/** One change staff make to a business's subscription (see above), with a reason, audited. */
export async function manageSubscription(businessId: string, input: Record<string, unknown>, now = new Date()) {
  const reason = reasonOf(input);
  await connectDb();
  const sub = Types.ObjectId.isValid(businessId) ? await subscriptionOf(businessId) : null;
  if (!sub) throw new HttpError(404, "not_found", "That business has no subscription.");
  const kind = String(input.action ?? "");
  const change = (fn: (session: ClientSession) => Promise<unknown>) =>
    adminAction(
      {
        action: "subscription.change",
        kind,
        target: { businessId, type: "subscription", id: sub._id },
        reason,
        before: snapshot(sub),
        after: (result: unknown) => result,
      },
      async (session) => {
        await fn(session);
        const after = await subscriptionOf(businessId, session);
        return snapshot(after!);
      },
    );
  const set = (fields: Partial<Subscription>, session: ClientSession) =>
    SubscriptionModel.updateOne({ _id: sub._id, businessId }, { $set: fields }, { session });

  switch (kind) {
    case "plan": {
      const plan = typeof input.plan === "string" ? await currentPlan(input.plan) : null;
      if (!plan) throw new HttpError(400, "invalid", "Choose a plan.", "plan");
      if (plan.archivedAt)
        throw new HttpError(400, "invalid", `${plan.name} is archived: choose a plan in use.`, "plan");
      const interval = input.interval as Interval;
      if (!INTERVALS.includes(interval)) throw new HttpError(400, "invalid", "Choose monthly or yearly.", "interval");
      const farms = input.farms;
      if (typeof farms !== "number" || !Number.isInteger(farms) || farms < 1 || farms > 500)
        throw new HttpError(400, "invalid", "Enter how many farms, from 1.", "farms");
      return change(async (session) => {
        await set({ interval, farmsPaidFor: farms, pendingInterval: null, pendingFarms: null }, session);
        await setSubscriptionPlan(businessId, plan.id, session);
      });
    }
    case "dates": {
      if (input.trialEndsAt) {
        if (sub.status !== "trialing") throw new HttpError(409, "not_trialing", "Only a trial has an end to move.");
        const end = futureDate(input.trialEndsAt, "trialEndsAt", now);
        return change((session) =>
          set(
            {
              trialEndsAt: end,
              currentPeriodEnd: end,
              trialRemindersSent: [],
              ...(sub.authorizationCode && { nextChargeAt: end }),
            },
            session,
          ),
        );
      }
      const next = futureDate(input.nextChargeAt, "nextChargeAt", now);
      if (sub.status !== "active") throw new HttpError(409, "not_active", "Only an active subscription renews.");
      return change((session) => set({ currentPeriodEnd: next, nextChargeAt: next }, session));
    }
    case "free_months": {
      const months = input.months;
      if (typeof months !== "number" || !Number.isInteger(months) || months < 1 || months > 24)
        throw new HttpError(400, "invalid", "Give from 1 to 24 months.", "months");
      if (sub.status !== "active" || !sub.currentPeriodEnd)
        throw new HttpError(409, "not_active", "Free months go on an active subscription.");
      let end = sub.currentPeriodEnd;
      for (let i = 0; i < months; i++) end = periodEnd(end, "monthly");
      return change((session) => set({ currentPeriodEnd: end, nextChargeAt: end }, session));
    }
    case "pause":
      if (sub.status !== "active" || sub.pausedAt)
        throw new HttpError(409, "not_active", "Only an active, running subscription pauses.");
      return change((session) => set({ pausedAt: now, nextChargeAt: null }, session));
    case "resume": {
      if (!sub.pausedAt) throw new HttpError(409, "not_paused", "It isn't paused.");
      // Past its period's end: a new period starts now, charged by the next daily run.
      const end = sub.currentPeriodEnd && sub.currentPeriodEnd > now ? sub.currentPeriodEnd : now;
      return change((session) => set({ pausedAt: null, currentPeriodEnd: end, nextChargeAt: end }, session));
    }
    case "cancel": {
      if (input.when === "now")
        return change(async (session) => {
          await moveSubscription(
            businessId,
            "cancelled",
            { cancelledAt: now, currentPeriodEnd: now, nextChargeAt: null, pausedAt: null },
            { session, now },
          );
        });
      if (sub.status !== "active" && sub.status !== "trialing")
        throw new HttpError(409, "not_running", "Only a running subscription can end with its period.");
      return change((session) => set({ cancelAtPeriodEnd: true, nextChargeAt: null }, session));
    }
    default:
      throw new HttpError(400, "invalid", "Choose what to change.", "action");
  }
}

/**
 * Gives back part or all of one of the business's payments to Fowlex, through Paystack (refund.issue),
 * with a reason. `key` is the console's for this refund: asked again with the same key (a double
 * click, a retry), it's the same refund and Paystack is asked once. Never more than what's left of
 * the payment; all of it marks the payment refunded.
 */
export async function refundBillingPayment(businessId: string, paymentId: string, input: Record<string, unknown>) {
  const reason = reasonOf(input);
  const key = typeof input.key === "string" && /^[\w-]{6,64}$/.test(input.key) ? input.key : "";
  if (!key) throw new HttpError(400, "invalid", "Refresh the page and try again.", "key");
  await connectDb();
  const payment =
    Types.ObjectId.isValid(businessId) && Types.ObjectId.isValid(paymentId)
      ? await BillingPaymentModel.findOne({ _id: paymentId, businessId }).setOptions(ALL_BUSINESSES).lean<PaymentDoc>()
      : null;
  if (!payment) throw new HttpError(404, "not_found", "That payment isn't this business's.");
  const reference = `rf_${paymentId}_${key}`;
  const done = payment.refunds?.find((r) => r.reference === reference);
  if (done) return { reference, amountKobo: done.amountKobo, status: done.status, already: true };
  if (payment.status !== "success" || payment.kind !== "subscription")
    throw new HttpError(409, "not_refundable", "Only a paid subscription payment can be refunded.");
  const left = payment.amountKobo - (payment.refundedKobo ?? 0);
  const amountKobo = input.amountKobo == null ? left : input.amountKobo;
  if (typeof amountKobo !== "number" || !Number.isInteger(amountKobo) || amountKobo < 1 || amountKobo > left)
    throw new HttpError(400, "invalid", `Refund from ₦0.01 to what's left (${left / 100}).`, "amountKobo");
  const admin = currentAdmin();
  const whole = amountKobo === left;

  // Claimed first, in the audited change: this key's refund exists once, within what was paid.
  await adminAction(
    {
      action: "refund.issue",
      target: { businessId, type: "billing_payment", id: payment._id },
      reason,
      before: { refundedKobo: payment.refundedKobo ?? 0 },
      after: { refundedKobo: (payment.refundedKobo ?? 0) + amountKobo, amountKobo, reference },
    },
    async (session) => {
      const claimed = await BillingPaymentModel.updateOne(
        {
          _id: payment._id,
          businessId,
          "refunds.reference": { $ne: reference },
          refundedKobo: payment.refundedKobo ?? 0,
        },
        {
          $push: { refunds: { reference, amountKobo, reason, byName: admin?.name ?? "", status: "pending" } },
          $inc: { refundedKobo: amountKobo },
        },
        { session },
      ).setOptions(ALL_BUSINESSES);
      if (!claimed.modifiedCount) throw new HttpError(409, "changed", "It changed a moment ago. Open it again.");
      // The money leaves Fowlex's Paystack: held on the platform wallet (its mirror) until Paystack says.
      await holdRefund(
        { reference, amountKobo, purpose: `Refund of ${payment.reference}`, paymentReference: payment.reference },
        session,
      );
    },
  );
  try {
    await refundPayment(payment.reference, whole ? undefined : amountKobo);
  } catch (error) {
    // Paystack refused or wasn't there: given back, and said so.
    await BillingPaymentModel.updateOne(
      { _id: payment._id, businessId, "refunds.reference": reference },
      { $set: { "refunds.$.status": "failed" }, $inc: { refundedKobo: -amountKobo } },
    ).setOptions(ALL_BUSINESSES);
    await releaseRefund(reference, (error as Error).message ?? "");
    throw error;
  }
  await settleRefund(reference);
  await BillingPaymentModel.updateOne(
    { _id: payment._id, businessId, "refunds.reference": reference },
    { $set: { "refunds.$.status": "sent", ...(whole && { status: "refunded" }) } },
  ).setOptions(ALL_BUSINESSES);
  return { reference, amountKobo, status: "sent" as const, already: false };
}

/** At most this many waiting payments are checked at once, so one click can't hold Paystack up for long. */
export const CHECK_AT_ONCE = 20;

/**
 * Asks Paystack about one business's waiting payments to Fowlex (payments.check): one by its id, or
 * every one still waiting (up to CHECK_AT_ONCE, oldest first). Each is settled as the webhook would
 * have settled it: paid, didn't go through, or still waiting. Checking again changes nothing that
 * is already settled. Logged once, with what each came to.
 */
export async function checkBillingPayments(businessId: string, input: Record<string, unknown>) {
  const one = typeof input.paymentId === "string" ? input.paymentId : null;
  if (!Types.ObjectId.isValid(businessId) || (one != null && !Types.ObjectId.isValid(one)))
    throw new HttpError(404, "not_found", "That payment isn't this business's.");
  await connectDb();
  const waiting = await BillingPaymentModel.find(one ? { _id: one, businessId } : { businessId, status: "pending" }, {
    reference: 1,
  })
    .sort({ createdAt: 1, _id: 1 })
    .limit(CHECK_AT_ONCE)
    .setOptions(ALL_BUSINESSES)
    .lean<{ _id: Types.ObjectId; reference: string }[]>();
  if (one && !waiting.length) throw new HttpError(404, "not_found", "That payment isn't this business's.");

  const checked: { id: string; reference: string; status: Settled | "error" }[] = [];
  for (const p of waiting) {
    let status: Settled | "error";
    try {
      status = await settleBillingPayment(p.reference);
    } catch (error) {
      // Paystack didn't answer for this one: the rest are still checked, and it stays waiting.
      console.error(error);
      status = "error";
    }
    checked.push({ id: String(p._id), reference: p.reference, status });
  }
  return adminAction(
    {
      action: "payments.check",
      target: { businessId, type: "billing_payment", id: one },
      after: { checked: checked.map(({ reference, status }) => ({ reference, status })) },
    },
    async () => ({ checked }),
  );
}

import "server-only";

import { randomBytes } from "node:crypto";

import { type ClientSession, Types } from "mongoose";

import { applyCardCheck, refundCardCheck } from "./card";
import { afterPaid } from "./expense";
import { issueInvoice } from "./invoices";
import { stopDeletionOnPayment } from "./retention";
import { type Verified, verifyPayment } from "./paystack";
import type { Price } from "./price";
import { type Interval, periodEnd } from "./status";
import { moveSubscription, setSubscriptionPlan, subscriptionOf } from "./subscriptions";
import { noteHealth } from "@/lib/admin/businesses";
import { connectDb, withTransaction } from "@/lib/db";
import { ALL_BUSINESSES, inBusiness } from "@/lib/tenancy/context";
import { type BillingPayment, BillingPaymentModel } from "@/models/billing-payment";
import { SubscriptionModel } from "@/models/subscription";
import { postBillingPayment } from "@/lib/wallets/billing";

export type PaymentDoc = BillingPayment & { _id: Types.ObjectId; createdAt?: Date };

/** A payment to Fowlex as the billing page lists it. */
export type BillingPaymentView = {
  id: string;
  reference: string;
  kind: string;
  status: string;
  channel: string | null;
  interval: Interval;
  farms: number;
  amountKobo: number;
  vatKobo: number;
  periodStart: string | null;
  periodEnd: string | null;
  paidAt: string | null;
  createdAt: string | null;
  failure: string;
  /** Given back by Fowlex, in all. */
  refundedKobo: number;
};

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);

export const toPaymentView = (p: PaymentDoc): BillingPaymentView => ({
  id: String(p._id),
  reference: p.reference,
  kind: p.kind,
  status: p.status,
  channel: p.channel ?? null,
  interval: p.interval as Interval,
  farms: p.farms ?? 1,
  amountKobo: p.amountKobo ?? 0,
  vatKobo: p.vatKobo ?? 0,
  periodStart: iso(p.periodStart),
  periodEnd: iso(p.periodEnd),
  paidAt: iso(p.paidAt),
  createdAt: iso(p.createdAt),
  failure: p.failure ?? "",
  refundedKobo: p.refundedKobo ?? 0,
});

/** Where Paystack may send an owner back to: the billing page, or setting up after sign-up. */
export const RETURN_PATHS = ["/settings/billing", "/setup"] as const;
/** The page Paystack sends the owner back to (with the reference): one of RETURN_PATHS, else billing. */
export const returnPath = (asked: unknown) =>
  RETURN_PATHS.includes(asked as (typeof RETURN_PATHS)[number]) ? (asked as string) : "/settings/billing";

/** A checkout's reference: whose it is, and random, so it's never guessed or reused. */
export const checkoutReference = (businessId: unknown) =>
  `bill_${String(businessId)}_${randomBytes(5).toString("hex")}`;

/** The price's parts as a payment keeps them. */
export const pricedFields = (price: Price, dealId: string | null) => ({
  interval: price.interval,
  farms: price.farms,
  amountKobo: price.total,
  baseKobo: price.base,
  discountKobo: price.discount,
  vatKobo: price.vat,
  vatRate: price.vatRate,
  lines: price.lines.map(({ label, amount }) => ({ label, amount })),
  dealId: dealId ? new Types.ObjectId(dealId) : null,
});

/** A business's payments to Fowlex, newest first. */
export async function paymentsOf(businessId: unknown, limit = 24) {
  await connectDb();
  // By when each was paid; those never paid (failed, waiting) by when they were tried.
  const rows = await BillingPaymentModel.find({ businessId: String(businessId) })
    .sort({ paidAt: -1, createdAt: -1, _id: -1 })
    .limit(limit)
    .lean<PaymentDoc[]>();
  return rows.map(toPaymentView);
}

/**
 * What a paid subscription payment does, in its transaction: the subscription is active on the
 * plan, interval and farms paid for, for the period paid (a renewal's was fixed up front; a
 * checkout's starts when it's paid), next charged at its end; a reusable card is saved for that.
 * A business with no subscription gets one.
 */
export async function applyPaid(payment: PaymentDoc, verified: Verified | null, now: Date, session: ClientSession) {
  const businessId = String(payment.businessId);
  const start = payment.periodStart ?? verified?.paidAt ?? now;
  const end = payment.periodEnd ?? periodEnd(start, payment.interval as Interval);
  const card = verified?.authorization;
  const saveCard = !!card?.reusable && (card.channel || verified?.channel) === "card";
  const fields = {
    planId: payment.planId!,
    interval: payment.interval,
    farmsPaidFor: payment.farms ?? 1,
    currentPeriodStart: start,
    currentPeriodEnd: end,
    nextChargeAt: end,
    trialEndsAt: null,
    cancelAtPeriodEnd: false,
    cancelledAt: null,
    // Paid: whatever was overdue is over.
    pastDueSince: null,
    retriesDone: 0,
    nextRetryAt: null,
    graceEndsAt: null,
    // What was paid for is what it's on now: nothing waits for the renewal.
    pendingInterval: null,
    pendingFarms: null,
    ...(saveCard && {
      authorizationCode: card!.code,
      card: {
        last4: card!.last4,
        brand: card!.brand,
        expMonth: card!.expMonth,
        expYear: card!.expYear,
        bank: card!.bank,
        email: verified?.email ?? null,
      },
    }),
  };
  if (!(await subscriptionOf(businessId, session)))
    await SubscriptionModel.create([{ businessId, ...fields, status: "active", statusChangedAt: now }], { session });
  else await moveSubscription(businessId, "active", fields, { session, now });
  await setSubscriptionPlan(businessId, payment.planId, session);
  // Paid: a deletion on its way (src/lib/billing/retention.ts) won't happen.
  await stopDeletionOnPayment(businessId, now, session);
  await BillingPaymentModel.updateOne(
    { _id: payment._id, businessId },
    { $set: { periodStart: start, periodEnd: end } },
    { session },
  );
  // Fowlex's invoice and receipt, numbered in this same transaction (src/lib/billing/invoices.ts).
  await issueInvoice(
    { ...payment, periodStart: start, periodEnd: end, paidAt: payment.paidAt ?? verified?.paidAt ?? now },
    now,
    session,
  );
}

/** What became of a payment checked with Paystack. */
export type Settled = "not_billing" | "pending" | "success" | "failed" | "refunded";

const FAILED = ["failed", "abandoned", "reversed"];

/**
 * Records what Paystack says about one of Fowlex's payments, once: paid (claimed in the same
 * transaction as what it pays for, so the webhook and the owner's return arriving together apply
 * it once), refused, or still waiting. A payment for less than was due stays waiting, for staff.
 * More than was due is Paystack's fee passed on to the owner (Fowlex's Paystack has "pass charges
 * to customer" on): kept as `paidKobo`, never an overpayment; the price and its invoice stay as due.
 */
export async function recordVerified(payment: PaymentDoc, verified: Verified | null, now = new Date()) {
  const businessId = String(payment.businessId);
  if (verified?.status === "success") {
    if (verified.amountKobo < (payment.amountKobo ?? 0)) {
      await BillingPaymentModel.updateOne(
        { _id: payment._id, businessId },
        { $set: { failure: `Paid ${verified.amountKobo} kobo of ${payment.amountKobo}` } },
      );
      console.warn(`[billing] ${payment.reference}: paid less than due`);
      return "pending" as const;
    }
    const applied = await withTransaction(async (session) => {
      const claimed = await BillingPaymentModel.findOneAndUpdate(
        { _id: payment._id, businessId, status: "pending" },
        {
          $set: {
            status: "success",
            paidAt: verified.paidAt ?? now,
            feeKobo: verified.feeKobo,
            paidKobo: verified.amountKobo,
            channel: verified.channel,
            failure: "",
          },
        },
        { session, returnDocument: "after" },
      ).lean<PaymentDoc>();
      if (!claimed) return false;
      if (claimed.kind === "subscription") await applyPaid(claimed, verified, now, session);
      else await applyCardCheck(claimed, verified, now, session);
      return true;
    });
    // A card check has done its work once the card is saved: it goes back.
    if (applied && payment.kind === "card_check") await refundCardCheck(payment.reference);
    // A subscription payment's invoice goes to the owners.
    if (applied && payment.kind === "subscription") {
      await afterPaid(payment._id);
      // Fowlex's income, into the platform wallet (src/lib/wallets/billing.ts). Never in the way of
      // the payment: one that fails here is posted by the daily billing run.
      await postBillingPayment(payment._id, now).catch((error) =>
        console.error("[billing] posting to the platform wallet", payment.reference, error),
      );
    }
    // How it stands in the console's Businesses list: its last charge was paid.
    if (applied && payment.kind === "subscription") await noteHealth(businessId, now);
    return applied ? ("success" as const) : ((await statusOf(payment)) ?? "pending");
  }
  if (verified && FAILED.includes(verified.status)) {
    await BillingPaymentModel.updateOne(
      { _id: payment._id, businessId, status: "pending" },
      { $set: { status: "failed", failure: verified.message || verified.status, channel: verified.channel } },
    );
    if (payment.kind === "subscription") await noteHealth(businessId, now);
    return "failed" as const;
  }
  return "pending" as const;
}

const statusOf = async (payment: PaymentDoc) =>
  (await BillingPaymentModel.findOne({ _id: payment._id, businessId: payment.businessId }, { status: 1 }).lean())
    ?.status as Settled | undefined;

/**
 * Settles one of Fowlex's own payments from Paystack's word on it: for the webhook
 * (charge.success) and the owner's return from checkout. "not_billing" when the reference isn't
 * one of Fowlex's (an invoice's payment, settled elsewhere).
 */
export async function settleBillingPayment(reference: string, now = new Date()): Promise<Settled> {
  await connectDb();
  const payment = await BillingPaymentModel.findOne({ reference }).setOptions(ALL_BUSINESSES).lean<PaymentDoc>();
  if (!payment) return "not_billing";
  if (payment.status !== "pending") return payment.status as Settled;
  return inBusiness(payment.businessId, async () => recordVerified(payment, await verifyPayment(reference), now));
}

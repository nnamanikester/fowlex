import "server-only";

import type { ClientSession, Types } from "mongoose";

import { refundPayment, type Verified } from "./paystack";
import { subscriptionOf } from "./subscriptions";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { BillingPaymentModel } from "@/models/billing-payment";
import { SubscriptionModel } from "@/models/subscription";

const DAY = 86_400_000;

/**
 * The small charge that checks a card and saves it, refunded at once (₦50, Paystack's usual card
 * check): how a trial that needs a card starts, and how any business puts a card on file.
 */
export const CARD_CHECK_KOBO = 5_000;

/**
 * A card check paid (in its transaction): the card is saved for renewals and, for a trial that was
 * waiting for it, the trial's days start now. The check is refunded after (refundCardCheck).
 */
export async function applyCardCheck(
  payment: { businessId: Types.ObjectId | null },
  verified: Verified,
  now: Date,
  session: ClientSession,
) {
  const card = verified.authorization;
  if (!card?.reusable) return;
  const businessId = String(payment.businessId);
  const sub = await subscriptionOf(businessId, session);
  if (!sub) return;
  const starting = sub.status === "trialing" && !!sub.trialAwaitingCard;
  const endsAt = starting ? new Date(now.getTime() + (sub.trialDays ?? 0) * DAY) : null;
  await SubscriptionModel.updateOne(
    { _id: sub._id, businessId },
    {
      $set: {
        authorizationCode: card.code,
        card: {
          last4: card.last4,
          brand: card.brand,
          expMonth: card.expMonth,
          expYear: card.expYear,
          bank: card.bank,
          email: verified.email,
        },
        ...(starting && {
          trialAwaitingCard: false,
          trialEndsAt: endsAt,
          currentPeriodStart: now,
          currentPeriodEnd: endsAt,
        }),
        // A trial with a card is charged at its end; a paid period at its end.
        nextChargeAt: sub.status === "trialing" ? (endsAt ?? sub.trialEndsAt) : (sub.currentPeriodEnd ?? null),
      },
    },
    { session },
  );
}

/** Gives the card check back, once it's applied. Paystack's trouble is logged; staff can refund by hand. */
export async function refundCardCheck(reference: string) {
  try {
    await refundPayment(reference);
    await BillingPaymentModel.updateOne({ reference, status: "success" }, { $set: { status: "refunded" } }).setOptions(
      ALL_BUSINESSES,
    );
  } catch (error) {
    console.error("[billing] refunding card check", reference, error);
  }
}

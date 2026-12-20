import "server-only";

import { cache } from "react";
import { type ClientSession, Types } from "mongoose";

import { assertMove, type Interval, readOnlyReason, type Standing, type SubscriptionStatus } from "./status";
import { connectDb } from "@/lib/db";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { type Subscription, SubscriptionModel } from "@/models/subscription";

type SubscriptionDoc = Subscription & { _id: Types.ObjectId };

/** A subscription as the app and the console show it: never the card's authorization code. */
export type SubscriptionView = {
  id: string;
  businessId: string;
  planId: string;
  interval: Interval;
  farmsPaidFor: number;
  status: SubscriptionStatus;
  statusChangedAt: string | null;
  cancelAtPeriodEnd: boolean;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  trialEndsAt: string | null;
  /** A trial that needs a card, waiting for it. */
  trialAwaitingCard: boolean;
  nextChargeAt: string | null;
  /** Paused by Fowlex's staff: no renewal charged, full use kept. */
  pausedAt: string | null;
  /** A charge that failed: since when, the retries made, the next, and the grace days' end. */
  pastDueSince: string | null;
  retriesDone: number;
  nextRetryAt: string | null;
  graceEndsAt: string | null;
  /** The saved card, as its owner knows it; null when there's none. */
  card: { last4: string; brand: string; expMonth: string; expYear: string; bank: string } | null;
};

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);

export function toSubscriptionView(doc: SubscriptionDoc): SubscriptionView {
  const card = doc.card;
  return {
    id: String(doc._id),
    businessId: String(doc.businessId),
    planId: String(doc.planId),
    interval: doc.interval as Interval,
    farmsPaidFor: doc.farmsPaidFor ?? 1,
    status: doc.status as SubscriptionStatus,
    statusChangedAt: iso(doc.statusChangedAt),
    cancelAtPeriodEnd: !!doc.cancelAtPeriodEnd,
    currentPeriodStart: iso(doc.currentPeriodStart),
    currentPeriodEnd: iso(doc.currentPeriodEnd),
    trialEndsAt: iso(doc.trialEndsAt),
    trialAwaitingCard: !!doc.trialAwaitingCard,
    nextChargeAt: iso(doc.nextChargeAt),
    pausedAt: iso(doc.pausedAt),
    pastDueSince: iso(doc.pastDueSince),
    retriesDone: doc.retriesDone ?? 0,
    nextRetryAt: iso(doc.nextRetryAt),
    graceEndsAt: iso(doc.graceEndsAt),
    card:
      doc.authorizationCode && card?.last4
        ? {
            last4: card.last4,
            brand: card.brand ?? "",
            expMonth: card.expMonth ?? "",
            expYear: card.expYear ?? "",
            bank: card.bank ?? "",
          }
        : null,
  };
}

/** A business's subscription, as stored; null when it has none yet. */
export async function subscriptionOf(businessId: unknown, session?: ClientSession) {
  await connectDb();
  return SubscriptionModel.findOne({ businessId: String(businessId) })
    .session(session ?? null)
    .lean<SubscriptionDoc>();
}

/** A business's subscription for the screen; null when it has none yet. */
export async function subscriptionView(businessId: unknown) {
  const sub = await subscriptionOf(businessId);
  return sub ? toSubscriptionView(sub) : null;
}

/**
 * Moves a business's subscription to `to`, with any other changes (`set`) in the same write. The
 * move must be in the table (src/lib/billing/status.ts), and is made only if the subscription is
 * still where it was read: two runs at once move it once. Returns the subscription after, or null
 * when another run moved it first.
 */
export async function moveSubscription(
  businessId: unknown,
  to: SubscriptionStatus,
  set: Partial<Subscription> = {},
  { session, now = new Date() }: { session?: ClientSession; now?: Date } = {},
) {
  const sub = await subscriptionOf(businessId, session);
  if (!sub) return null;
  const from = sub.status as SubscriptionStatus;
  assertMove(from, to);
  return SubscriptionModel.findOneAndUpdate(
    { _id: sub._id, businessId: sub.businessId, status: from },
    { $set: { ...set, status: to, ...(from !== to && { statusChangedAt: now }) } },
    { returnDocument: "after", session },
  ).lean<SubscriptionDoc>();
}

/**
 * Puts a business on a plan version for billing and for what it may use, together: the
 * subscription's plan (the source) and Business.planId (its copy), in one transaction's
 * `session`. Any move waiting for its renewal is done with.
 */
export async function setSubscriptionPlan(businessId: unknown, planId: unknown, session?: ClientSession) {
  const id = new Types.ObjectId(String(planId));
  await connectDb();
  await SubscriptionModel.updateOne({ businessId: String(businessId) }, { $set: { planId: id } }, { session });
  await BusinessModel.updateOne(
    { _id: String(businessId) },
    { $set: { planId: id, pendingPlanId: null } },
    { session },
  ).setOptions(ALL_BUSINESSES);
}

/** Why a business only reads now (src/lib/billing/status.ts readOnlyReason); null when it doesn't. */
export async function businessReadOnlyReason(businessId: unknown, now = new Date()) {
  await connectDb();
  const sub = await SubscriptionModel.findOne(
    { businessId: String(businessId) },
    {
      status: 1,
      currentPeriodEnd: 1,
      trialAwaitingCard: 1,
      trialEndsAt: 1,
      authorizationCode: 1,
      cancelAtPeriodEnd: 1,
      graceEndsAt: 1,
      pastDueSince: 1,
    },
  ).lean();
  return readOnlyReason(sub as Standing | null, now);
}

/** Whether a business only reads now (src/lib/billing/status.ts isReadOnly). */
export async function businessReadOnly(businessId: unknown, now = new Date()) {
  return (await businessReadOnlyReason(businessId, now)) !== null;
}

/** Why a business only reads, once per request (the shell's modal and banner, the write guard). */
export const readOnlyReasonNow = cache((businessId: string) => businessReadOnlyReason(businessId));

/** Whether a business only reads, once per request (the write guard). */
export const readOnlyNow = cache(async (businessId: string) => (await readOnlyReasonNow(businessId)) !== null);

/**
 * A payment the business owes now (a failed charge being retried, or its grace days), for the
 * shell's banner: null when nothing is due.
 */
export async function paymentDue(businessId: unknown) {
  await connectDb();
  const sub = await SubscriptionModel.findOne(
    { businessId: String(businessId) },
    { status: 1, nextRetryAt: 1, graceEndsAt: 1 },
  ).lean();
  if (sub?.status !== "past_due" && sub?.status !== "grace") return null;
  return {
    status: sub.status as "past_due" | "grace",
    nextRetryAt: iso(sub.nextRetryAt),
    graceEndsAt: iso(sub.graceEndsAt),
  };
}

/** A payment the business owes now, once per request (the shell's banner). */
export const paymentDueNow = cache((businessId: string) => paymentDue(businessId));

import { type HydratedDocument, type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type BusinessBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";
import { INTERVALS, SUBSCRIPTION_STATUSES } from "@/lib/billing/status";

/**
 * What one business pays Fowlex for: the plan version it's on, monthly or yearly, how many farms
 * it pays for, and where that stands (src/lib/billing/status.ts). One per business.
 *
 * Its `planId` is the source of truth for the plan; Business.planId is a copy kept with it, written
 * in the same transaction by billing (src/lib/billing/subscriptions.ts), so what a business may
 * use (entitlementsOf) reads one field and never waits on billing.
 *
 * The card on file is Paystack's reusable authorization: its code (to charge it again, never shown
 * or logged) and what identifies the card to its owner (last four digits, brand, expiry). Card
 * numbers never reach Fowlex.
 */
const schema = new Schema({
  planId: { type: Schema.Types.ObjectId, ref: "Plan", required: true },
  interval: { type: String, enum: INTERVALS, default: "monthly" },
  /** Farms the price covers: the plan's included farms, plus any extra farms bought. */
  farmsPaidFor: {
    type: Number,
    default: 1,
    min: 1,
    validate: { validator: Number.isInteger, message: "Farms paid for is a whole number." },
  },
  status: { type: String, enum: SUBSCRIPTION_STATUSES, default: "trialing" },
  /** When the status last moved. */
  statusChangedAt: { type: Date, default: () => new Date() },
  /**
   * A change that waits for the renewal (src/lib/billing/changes.ts): monthly or yearly, and the
   * farms, from then. The plan it moves to is Business.pendingPlanId. Null when none waits.
   */
  pendingInterval: { type: String, enum: [...INTERVALS, null], default: null },
  pendingFarms: { type: Number, default: null, min: 1 },
  /**
   * Paused by Fowlex's staff (src/lib/billing/admin.ts): no renewal is charged and the business
   * keeps full use; the time paused is free. Null when it isn't paused.
   */
  pausedAt: { type: Date, default: null },
  /** Stops at the end of the period: no renewal, then cancelled. */
  cancelAtPeriodEnd: { type: Boolean, default: false },
  cancelledAt: { type: Date, default: null },
  /** The period paid for (or the trial): from its start to its end. */
  currentPeriodStart: { type: Date, default: null },
  currentPeriodEnd: { type: Date, default: null },
  trialEndsAt: { type: Date, default: null },
  /** A trial that needs a card, waiting for it: read-only until it's saved, then its days start. */
  trialAwaitingCard: { type: Boolean, default: false },
  /** The trial's length, from the plan when it began (for one that starts when the card is saved). */
  trialDays: { type: Number, default: 0, min: 0 },
  /** The reminders sent for this trial, by days left (7, 3, 1). */
  trialRemindersSent: { type: [Number], default: [] },
  /** When the saved card is next charged; null with no card, or nothing to charge. */
  nextChargeAt: { type: Date, default: null },
  /**
   * A charge that didn't go through (src/lib/billing/dunning.ts): when the first try failed, the
   * retries made since (1 to 3), when the next is due, and the end of the grace days after them.
   * All cleared once it's paid.
   */
  pastDueSince: { type: Date, default: null },
  retriesDone: { type: Number, default: 0, min: 0 },
  nextRetryAt: { type: Date, default: null },
  graceEndsAt: { type: Date, default: null },
  /** Paystack's authorization code for the saved card: charged on renewal, never shown. */
  authorizationCode: { type: String, default: null },
  card: {
    last4: { type: String, default: null },
    brand: { type: String, default: null },
    expMonth: { type: String, default: null },
    expYear: { type: String, default: null },
    bank: { type: String, default: null },
    /** The email Paystack holds the card under: renewals are charged with it. */
    email: { type: String, default: null },
  },
});
schema.plugin(basePlugin, {
  level: "business",
  unique: true,
  audit: { label: () => "Subscription", redact: ["authorizationCode"] },
});
// The daily billing job's two scans: renewals due, and trials ending.
schema.index({ status: 1, currentPeriodEnd: 1 });
schema.index({ status: 1, trialEndsAt: 1 });
// Its retries and grace days running out.
schema.index({ status: 1, nextRetryAt: 1 });
schema.index({ status: 1, graceEndsAt: 1 });
// The console's Subscriptions desk, sorted by next charge across businesses.
schema.index({ nextChargeAt: 1 });

export type Subscription = InferSchemaType<typeof schema> & BusinessBase;
export type SubscriptionDocument = HydratedDocument<Subscription, SoftDeleteMethods>;

export const SubscriptionModel =
  (models.Subscription as Model<Subscription, object, SoftDeleteMethods>) ?? model("Subscription", schema);

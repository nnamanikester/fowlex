import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

import { type BusinessBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";

/**
 * Where a withdrawal is (src/lib/wallets/withdrawals.ts). Its money is held on the wallet from the
 * moment it's asked for, whatever it waits for:
 * - approval: a second owner must approve it (above the business's two-person amount), for 24 hours;
 * - review: Fowlex's staff must look at it first (`reviewReasons`);
 * - pending / otp: Paystack is sending it;
 * - success: it landed (the hold settled); failed: it didn't (released); reversed: it came back;
 * - rejected (a second owner or Fowlex said no), expired (no second owner in 24 hours), cancelled
 *   (the bank account changed, or the wallet's guard stopped it before sending): released.
 */
export const WITHDRAWAL_STATUSES = [
  "approval",
  "review",
  "pending",
  "otp",
  "success",
  "failed",
  "reversed",
  "rejected",
  "expired",
  "cancelled",
] as const;
export type WithdrawalStatus = (typeof WITHDRAWAL_STATUSES)[number];

/** Why Fowlex looks first. */
export const REVIEW_REASONS = ["first", "large", "new_device", "many"] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];

const person = new Schema(
  { id: { type: Schema.Types.ObjectId, default: null }, name: { type: String, default: "" } },
  { _id: false },
);

/**
 * The business taking money out of its wallet to its own verified bank account, through Paystack.
 * `key` is the idempotency key the screen made for this one request: the same key twice (a double
 * tap) is the same withdrawal, sent once. `reference` (Fowlex-wide, from it) is Paystack's.
 */
const schema = new Schema(
  {
    key: { type: String, required: true },
    reference: { type: String, required: true },
    amountKobo: { type: Number, required: true, min: 1 },
    currency: { type: String, required: true },
    charges: {
      paystackFee: { type: Number, default: 0 },
      fowlexCharge: { type: Number, default: 0 },
      total: { type: Number, default: 0 },
    },
    status: { type: String, enum: WITHDRAWAL_STATUSES, required: true },
    requestedBy: { type: person, required: true },
    /** The hold on the wallet. */
    walletTxId: { type: Schema.Types.ObjectId, ref: "WalletTransaction", default: null },
    /** The account it goes to, as it was when asked for. */
    bank: {
      type: new Schema(
        {
          recipientCode: { type: String, required: true },
          bankName: { type: String, default: "" },
          accountNumber: { type: String, required: true },
          accountName: { type: String, required: true },
        },
        { _id: false },
      ),
      required: true,
    },
    /** A second owner's approval: needed above `aboveKobo`, by `expiresAt`. */
    approval: {
      type: new Schema(
        {
          aboveKobo: { type: Number, required: true },
          expiresAt: { type: Date, required: true },
          by: { type: person, default: null },
          at: { type: Date, default: null },
        },
        { _id: false },
      ),
      default: null,
    },
    reviewReasons: { type: [{ type: String, enum: REVIEW_REASONS }], default: [] },
    /** Fowlex's decision on it (withdrawal.review), or a second owner's no. */
    decision: {
      type: new Schema(
        {
          by: { type: String, default: "" },
          at: { type: Date, required: true },
          approved: { type: Boolean, required: true },
          reason: { type: String, default: "" },
        },
        { _id: false },
      ),
      default: null,
    },
    device: {
      fingerprint: { type: String, default: "" },
      ip: { type: String, default: "" },
      userAgent: { type: String, default: "" },
    },
    transferCode: { type: String, default: null },
    transferId: { type: String, default: null },
    feeKobo: { type: Number, default: 0 },
    failure: { type: String, default: "" },
    sentAt: { type: Date, default: null },
    settledAt: { type: Date, default: null },
    /**
     * A failed transfer sent again by Fowlex (src/lib/wallets/withdrawal-desk.ts retryWithdrawal):
     * the new withdrawal names the one it retries, and that one names its retry, so it's tried once.
     */
    retryOf: { type: Schema.Types.ObjectId, ref: "Withdrawal", default: null },
    retriedAs: { type: Schema.Types.ObjectId, ref: "Withdrawal", default: null },
  },
  { optimisticConcurrency: true },
);
schema.plugin(basePlugin, { level: "business", audit: { label: (w) => String(w.reference) } });
schema.index({ reference: 1 }, { unique: true });
schema.index({ businessId: 1, key: 1 }, { unique: true });
schema.index({ status: 1, createdAt: 1 });
/** A business's withdrawals, newest first (the wallet page). */
schema.index({ businessId: 1, createdAt: -1, _id: -1 });

export type Withdrawal = InferSchemaType<typeof schema> & BusinessBase;
export type WithdrawalDoc = Omit<Withdrawal, "bank"> & {
  _id: Types.ObjectId;
  bank: { recipientCode: string; bankName?: string | null; accountNumber: string; accountName: string };
};

export const WithdrawalModel =
  (models.Withdrawal as Model<Withdrawal, object, SoftDeleteMethods>) ?? model("Withdrawal", schema);

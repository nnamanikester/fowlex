import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

import { WALLET_MODES } from "./wallet";

export const PLATFORM_WITHDRAWAL_STATUSES = ["pending", "otp", "success", "failed", "reversed"] as const;
export type PlatformWithdrawalStatus = (typeof PLATFORM_WITHDRAWAL_STATUSES)[number];

/**
 * Fowlex taking its own money (`ours`: the platform wallet less what businesses hold) out of its
 * Paystack balance to its company bank account (src/lib/wallets/own-withdrawal.ts): held on the
 * platform wallet first, then sent, settled or released with Paystack's answer. `key` is the
 * console's idempotency key for the request; `reference` (from it) is Paystack's.
 *
 * Fowlex's own (no business); every one is in the admin audit log with its reason.
 */
const schema = new Schema(
  {
    mode: { type: String, enum: WALLET_MODES, required: true },
    key: { type: String, required: true },
    reference: { type: String, required: true },
    amountKobo: { type: Number, required: true, min: 1 },
    /** Paystack's fee as held (the schedule's), then as Paystack charged it. */
    feeKobo: { type: Number, default: 0 },
    status: { type: String, enum: PLATFORM_WITHDRAWAL_STATUSES, default: "pending" },
    walletTxId: { type: Schema.Types.ObjectId, ref: "WalletTransaction", required: true },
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
    by: {
      id: { type: Schema.Types.ObjectId, ref: "PlatformUser", required: true },
      name: { type: String, default: "" },
    },
    reason: { type: String, required: true },
    transferCode: { type: String, default: null },
    transferId: { type: String, default: null },
    failure: { type: String, default: "" },
    sentAt: { type: Date, default: null },
    settledAt: { type: Date, default: null },
  },
  { timestamps: true },
);
schema.index({ reference: 1 }, { unique: true });
schema.index({ mode: 1, key: 1 }, { unique: true });
// The Treasury card's withdrawals, newest first.
schema.index({ mode: 1, createdAt: -1 });

export type PlatformWithdrawal = InferSchemaType<typeof schema>;
export type PlatformWithdrawalDoc = PlatformWithdrawal & { _id: Types.ObjectId; createdAt: Date };

export const PlatformWithdrawalModel =
  (models.PlatformWithdrawal as Model<PlatformWithdrawal>) ?? model("PlatformWithdrawal", schema);

import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type BusinessBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";

export const PAYOUT_STATUSES = ["pending", "otp", "success", "failed", "reversed"] as const;

/**
 * One Paystack transfer out of a business's wallet: saved (pending) with the hold on its wallet
 * before the money moves, with a reference Paystack refuses to use twice (its idempotency key),
 * then settled by Paystack's answer, its webhook or the settle pass, exactly once.
 */
const schema = new Schema(
  {
    expenseId: { type: Schema.Types.ObjectId, ref: "Expense", required: true },
    /** The supplier paid, or null for a bank account paid without saving a supplier. */
    supplierId: { type: Schema.Types.ObjectId, ref: "Supplier", default: null },
    amountKobo: { type: Number, required: true, min: 1 },
    reference: { type: String, required: true },
    transferCode: { type: String, default: null },
    /** Paystack's id for the transfer: its balance ledger names transfers by it. */
    transferId: { type: String, default: null },
    status: { type: String, enum: PAYOUT_STATUSES, default: "pending" },
    /** Paystack's actual transfer fee, once it's sent. */
    feeKobo: { type: Number, default: 0 },
    /** What the business was shown and is held for: Paystack's fee and Fowlex's charge, and their total with the amount. */
    charges: {
      paystackFee: { type: Number, default: 0 },
      fowlexCharge: { type: Number, default: 0 },
      total: { type: Number, default: 0 },
    },
    /** The hold on the business's wallet (src/lib/wallets/payouts.ts); null for payouts from before wallets. */
    walletTxId: { type: Schema.Types.ObjectId, ref: "WalletTransaction", default: null },
    /** Who it went to, as it was when sent. */
    recipient: {
      code: { type: String, required: true },
      accountName: { type: String, required: true },
      bankName: { type: String, default: "" },
      accountNumber: { type: String, required: true },
    },
    reason: { type: String, default: "" },
    failure: { type: String, default: "" },
    settledAt: { type: Date, default: null },
  },
  { optimisticConcurrency: true },
);

schema.plugin(basePlugin, { level: "business", audit: { label: (p) => String(p.reference) } });
schema.index({ reference: 1 }, { unique: true });
// An expense's transfers, newest first, a page at a time.
schema.index({ businessId: 1, expenseId: 1, createdAt: -1 });
// One transfer in flight per expense: a second Pay (two taps, two phones) can't start another.
schema.index(
  { expenseId: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ["pending", "otp"] }, deletedAt: null } },
);

export type Payout = InferSchemaType<typeof schema> & BusinessBase;
export const PayoutModel = (models.Payout as Model<Payout, object, SoftDeleteMethods>) ?? model("Payout", schema);

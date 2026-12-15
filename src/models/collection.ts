import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type BusinessBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";

/**
 * Money on its way into Fowlex's Paystack for a business: a one-off bank account Paystack made
 * ("Pay with Transfer") or its checkout (card, bank app, USSD), for paying one invoice or for the
 * business topping up its own wallet. Saved (waiting) before the payer is sent to Paystack, so
 * money can never land with nothing to tell whose it is. When it lands (webhook, a check, or the
 * settle pass), it's settled once: the invoice paid and the wallets credited together
 * (src/lib/wallets/deposits.ts).
 */
export const COLLECTION_PURPOSES = ["invoice", "top_up"] as const;
const schema = new Schema({
  /** A one-off bank account (transfer), or Paystack's checkout page (card, bank app, USSD). */
  kind: { type: String, enum: ["transfer", "checkout"], default: "transfer" },
  /** Paying an invoice, or the business putting money in its own wallet. */
  purpose: { type: String, enum: COLLECTION_PURPOSES, default: "invoice" },
  invoiceId: {
    type: Schema.Types.ObjectId,
    ref: "Invoice",
    default: null,
    validate: {
      validator(this: { purpose?: string }, v: unknown) {
        return this.purpose === "top_up" || v != null;
      },
      message: "A payment for an invoice names its invoice.",
    },
  },
  reference: { type: String, required: true },
  /**
   * What Fowlex asked Paystack for: the bill, plus Paystack's fee on a transfer account when the
   * customer pays it (Paystack's checkout adds its fee itself, so a checkout asks the bill).
   */
  amountKobo: { type: Number, required: true, min: 1 },
  /** The bill: what it pays off on the invoice (or tops up the wallet by), when that differs from `amountKobo`. */
  invoiceKobo: { type: Number, default: null, min: 1 },
  /**
   * Who was asked to pay Paystack's fee when it was asked for (the fee schedule's `feePaidBy` then),
   * so it settles that way whatever the setting is by the time the money comes. Null: the business
   * (everything asked for before the setting).
   */
  feePaidBy: { type: String, enum: ["customer", "business", null], default: null },
  /** The email Paystack was given: the customer's, or one made from the invoice number. */
  email: { type: String, required: true },
  accountNumber: { type: String, default: "" },
  accountName: { type: String, default: "" },
  bankName: { type: String, default: "" },
  /** When a transfer account stops working; checkouts don't run out. */
  expiresAt: { type: Date, default: null },
  /** Where the customer pays, for a checkout. */
  authorizationUrl: { type: String, default: "" },
  /** What Paystack kept for taking it, once paid: booked as a bank charge. */
  feeKobo: { type: Number, default: 0 },
  /** What the payer really paid, once paid (Paystack's verified amount: with its fee, when they paid it). */
  paidKobo: { type: Number, default: null },
  /** waiting: saved, the payer sent to Paystack; expired: never paid (or Paystack wouldn't start it). */
  status: { type: String, enum: ["waiting", "paid", "expired"], default: "waiting" },
  /** The business wallet the money goes to, once paid. */
  walletId: { type: Schema.Types.ObjectId, ref: "Wallet", default: null },
  paidAt: { type: Date, default: null },
  paymentId: { type: Schema.Types.ObjectId, ref: "Payment", default: null },
});
schema.plugin(basePlugin, { level: "business", audit: { label: (c) => String(c.reference) } });
schema.index({ reference: 1 }, { unique: true });
schema.index({ businessId: 1, invoiceId: 1, status: 1 });

export type Collection = InferSchemaType<typeof schema> & BusinessBase;
export const CollectionModel =
  (models.Collection as Model<Collection, object, SoftDeleteMethods>) ?? model("Collection", schema);

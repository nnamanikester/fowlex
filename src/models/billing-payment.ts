import { type HydratedDocument, type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type BusinessBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";
import { INTERVALS } from "@/lib/billing/status";

export const BILLING_PAYMENT_KINDS = ["subscription", "card_check"] as const;
export const BILLING_PAYMENT_STATUSES = ["pending", "success", "failed", "refunded"] as const;

const kobo = {
  type: Number,
  default: 0,
  validate: { validator: Number.isInteger, message: "{PATH} must be whole kobo." },
};

/**
 * One payment a business makes to Fowlex, on Fowlex's own Paystack account: a subscription period
 * paid at checkout or charged at renewal, or the small check that saves a card for a trial
 * (`card_check`, refunded). Its `reference` is Paystack's, and unique: a renewal's is fixed by the
 * business and period (src/lib/billing/renewals.ts), so a retry can never charge twice.
 *
 * It keeps the price as it was charged (priceOf's parts, VAT apart) so invoices and the books read
 * it as it was. Each successful one with money in it is posted to the platform wallet's ledger
 * (src/lib/wallets/billing.ts), which sets `postedAt`.
 */
const schema = new Schema({
  reference: { type: String, required: true },
  kind: { type: String, enum: BILLING_PAYMENT_KINDS, default: "subscription" },
  status: { type: String, enum: BILLING_PAYMENT_STATUSES, default: "pending" },
  /** How it was started: the owner at checkout, or the daily job charging the saved card. */
  method: { type: String, enum: ["checkout", "renewal", "trial_end", "change"], default: "checkout" },
  /** How it was paid, as Paystack says (card, bank_transfer, …), once known. */
  channel: { type: String, default: null },
  planId: { type: Schema.Types.ObjectId, ref: "Plan", default: null },
  interval: { type: String, enum: INTERVALS, default: "monthly" },
  farms: { type: Number, default: 1, min: 1 },
  /** The period it pays for: fixed up front for a renewal, from when it's paid for a checkout. */
  periodStart: { type: Date, default: null },
  periodEnd: { type: Date, default: null },
  /** What was charged in all, and its parts (priceOf). */
  amountKobo: kobo,
  baseKobo: kobo,
  discountKobo: kobo,
  vatKobo: kobo,
  vatRate: { type: Number, default: 0 },
  lines: { type: [{ _id: false, label: String, amount: Number }], default: [] },
  dealId: { type: Schema.Types.ObjectId, ref: "Deal", default: null },
  /** Paystack's fee on it, once known. */
  feeKobo: { type: Number, default: null },
  /**
   * What Paystack took from the payer in all, once paid: `amountKobo` plus Paystack's fee when the
   * fee was passed on to the owner (Paystack's "pass charges to customer" adds it at checkout).
   * The invoice stays `amountKobo`; the platform wallet gains this less `feeKobo`. Null: the amount.
   */
  paidKobo: { type: Number, default: null },
  paidAt: { type: Date, default: null },
  /** Why it didn't go through, in Paystack's words. */
  failure: { type: String, default: "" },
  /**
   * Money given back by Fowlex's staff (src/lib/billing/admin.ts), each through Paystack once: its
   * own reference (`rf_<payment>_<key>`, the console's key for that refund), the amount (part or
   * all), and where it stands. `refundedKobo` is their total, never more than was paid.
   */
  refunds: {
    type: [
      {
        _id: false,
        reference: { type: String, required: true },
        amountKobo: { type: Number, required: true, min: 1 },
        status: { type: String, enum: ["pending", "sent", "failed"], default: "pending" },
        reason: { type: String, default: "" },
        byName: { type: String, default: "" },
        at: { type: Date, default: () => new Date() },
      },
    ],
    default: [],
  },
  refundedKobo: { type: Number, default: 0, min: 0 },
  /**
   * When it was posted to the platform wallet's ledger (its line's reference is this payment's). Set
   * with no line for payments from before the ledger: their money is in the opening balance.
   */
  postedAt: { type: Date, default: null },
});
schema.plugin(basePlugin, { level: "business", audit: { label: (p) => `Fowlex payment ${String(p.reference)}` } });
schema.index({ reference: 1 }, { unique: true });
schema.index({ businessId: 1, createdAt: -1 });

export type BillingPayment = InferSchemaType<typeof schema> & BusinessBase;
export type BillingPaymentDocument = HydratedDocument<BillingPayment, SoftDeleteMethods>;

export const BillingPaymentModel =
  (models.BillingPayment as Model<BillingPayment, object, SoftDeleteMethods>) ?? model("BillingPayment", schema);

import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type BusinessBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";
import { PAYMENT_METHODS } from "@/lib/payments/rules";

/**
 * Money a customer paid against an invoice: how much, how and when, with the bank or Paystack
 * reference. An invoice can be paid in parts; its `paidKobo` is the sum of these.
 */
const schema = new Schema({
  invoiceId: { type: Schema.Types.ObjectId, ref: "Invoice", required: true },
  customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
  amountKobo: { type: Number, required: true, min: 1 },
  method: { type: String, enum: PAYMENT_METHODS, required: true },
  reference: { type: String, trim: true, default: "" },
  date: { type: String, required: true },
  notes: { type: String, trim: true, default: "" },
  /** The request it was saved with from a phone (docs/offline.md): sent again, the same payment. */
  clientRequestId: { type: String, default: null },
});

schema.plugin(basePlugin, {
  level: "business",
  audit: { label: (p) => `Payment of ${String(p.amountKobo)} kobo`, exclude: ["clientRequestId"] },
});
schema.index(
  { businessId: 1, clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: "string" } } },
);
// An invoice's payments, newest first (pagePayments).
schema.index({ businessId: 1, invoiceId: 1, date: -1, _id: -1 });
schema.index({ businessId: 1, customerId: 1, date: 1 });

export type Payment = InferSchemaType<typeof schema> & BusinessBase;
export const PaymentModel = (models.Payment as Model<Payment, object, SoftDeleteMethods>) ?? model("Payment", schema);

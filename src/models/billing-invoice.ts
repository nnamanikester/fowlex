import { type HydratedDocument, type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type BusinessBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";
import { INTERVALS } from "@/lib/billing/status";

const kobo = {
  type: Number,
  default: 0,
  validate: { validator: Number.isInteger, message: "{PATH} must be whole kobo." },
};

/**
 * Fowlex's invoice and receipt for one successful subscription payment (src/lib/billing/invoices.ts):
 * one per BillingPayment, numbered in one sequence across Fowlex (`FWX-<year>-<000001>`, taken in
 * the same transaction as the payment is applied, so no number is skipped or used twice).
 *
 * It copies what it says at the moment it's issued: the price's parts as the payment stored them
 * (never priced again), Fowlex's name, address and tax number then, and who it's billed to, so a
 * later change to any of them leaves it as it was. A period a deal made free gets one for ₦0.
 */
const schema = new Schema({
  number: { type: String, required: true },
  paymentId: { type: Schema.Types.ObjectId, ref: "BillingPayment", required: true },
  reference: { type: String, required: true },
  issuedAt: { type: Date, required: true },
  paidAt: { type: Date, default: null },
  channel: { type: String, default: null },
  seller: {
    name: { type: String, default: "Fowlex" },
    address: { type: String, default: "" },
    taxNumber: { type: String, default: "" },
  },
  buyer: {
    name: { type: String, default: "" },
    email: { type: String, default: "" },
  },
  planName: { type: String, default: "" },
  interval: { type: String, enum: INTERVALS, default: "monthly" },
  farms: { type: Number, default: 1 },
  periodStart: { type: Date, default: null },
  periodEnd: { type: Date, default: null },
  lines: { type: [{ _id: false, label: String, amount: Number }], default: [] },
  baseKobo: kobo,
  discountKobo: kobo,
  vatKobo: kobo,
  vatRate: { type: Number, default: 0 },
  totalKobo: kobo,
  /** When it was emailed to the owners; null until then (the daily job sends any left behind). */
  emailedAt: { type: Date, default: null },
});
schema.plugin(basePlugin, { level: "business", audit: { label: (i) => `Fowlex invoice ${String(i.number)}` } });
schema.index({ number: 1 }, { unique: true });
schema.index({ paymentId: 1 }, { unique: true });
schema.index({ businessId: 1, issuedAt: -1 });
schema.index({ emailedAt: 1 });

export type BillingInvoice = InferSchemaType<typeof schema> & BusinessBase;
export type BillingInvoiceDocument = HydratedDocument<BillingInvoice, SoftDeleteMethods>;

export const BillingInvoiceModel =
  (models.BillingInvoice as Model<BillingInvoice, object, SoftDeleteMethods>) ?? model("BillingInvoice", schema);

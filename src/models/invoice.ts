import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type BusinessBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";
import { INVOICE_STATES } from "@/lib/invoices/rules";

/**
 * A bill to a customer for delivered orders. Its number is taken when it's made and never reused:
 * an invoice isn't deleted, it's voided (keeping its number) and its orders can be billed again.
 * Payments (step 6.5) add up in `paidKobo`.
 */
const schema = new Schema(
  {
    number: { type: String, required: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
    orderIds: { type: [{ type: Schema.Types.ObjectId, ref: "SalesOrder" }], default: [] },
    lines: {
      type: [
        new Schema(
          {
            orderId: { type: Schema.Types.ObjectId, ref: "SalesOrder", default: null },
            description: { type: String, required: true },
            amountKobo: { type: Number, required: true, min: 0 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    issueDate: { type: String, required: true },
    dueDate: { type: String, required: true },
    subtotalKobo: { type: Number, required: true, min: 0 },
    discountKobo: { type: Number, default: 0, min: 0 },
    /** VAT at the rate in force when it was made; null when VAT was off. */
    vatRateBps: { type: Number, default: null },
    vatKobo: { type: Number, default: 0, min: 0 },
    totalKobo: { type: Number, required: true, min: 0 },
    paidKobo: { type: Number, default: 0, min: 0 },
    notes: { type: String, trim: true, default: "" },
    state: { type: String, enum: INVOICE_STATES, default: "draft" },
    sentAt: { type: Date, default: null },
    /** How many overdue reminders the customer has had (REMIND_AFTER_DAYS). */
    remindersSent: { type: Number, default: 0 },
    /** The private key in the invoice's pay link (/pay/<token>): anyone with the link can pay it. */
    payToken: { type: String, default: null },
    sentTo: { type: String, default: "" },
    voidedAt: { type: Date, default: null },
    voidReason: { type: String, default: "" },
    /**
     * The id a phone made for it with no signal (docs/offline.md, "Invoices, contracts and
     * payments"): what was saved after it on that phone (sending it, a payment) finds it by this,
     * even when it took the id of an order's own invoice. Null for one made with a signal.
     */
    phoneId: { type: String, default: null },
    /** The request it was last emailed with from a phone: sent again, it isn't emailed twice. */
    sendRequestId: { type: String, default: null },
  },
  { optimisticConcurrency: true },
);

schema.plugin(basePlugin, {
  level: "business",
  audit: { label: (i) => String(i.number), exclude: ["phoneId", "sendRequestId"] },
});
schema.index({ payToken: 1 }, { unique: true, partialFilterExpression: { payToken: { $type: "string" } } });
schema.index({ businessId: 1, number: 1 }, { unique: true });
schema.index(
  { businessId: 1, phoneId: 1 },
  { unique: true, partialFilterExpression: { phoneId: { $type: "string" } } },
);
schema.index({ businessId: 1, customerId: 1, state: 1 });
// Lists, newest first (pageInvoices).
schema.index({ businessId: 1, issueDate: -1, number: -1 });
// The list sorted by a column (INVOICE_SORTS), `_id` breaking ties: either way, an index walk.
schema.index({ businessId: 1, dueDate: 1, _id: 1 });
schema.index({ businessId: 1, totalKobo: 1, _id: 1 });
schema.index({ businessId: 1, paidKobo: 1, _id: 1 });

export type Invoice = InferSchemaType<typeof schema> & BusinessBase;
export const InvoiceModel = (models.Invoice as Model<Invoice, object, SoftDeleteMethods>) ?? model("Invoice", schema);

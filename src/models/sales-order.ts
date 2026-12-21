import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type BusinessBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";
import { PRICINGS } from "@/lib/contracts/rules";
import { ORDER_STATUSES } from "@/lib/sales/rules";

/**
 * Birds a customer buys: from which batches, how many, their weight and price, the delivery day
 * and charge. Delivered, the birds leave their batch's live count; invoiced, it's on an invoice.
 * The price comes from the customer's contract on the delivery day when one runs.
 */
const schema = new Schema(
  {
    number: { type: String, required: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
    /** The contract that priced it, if one ran on the delivery day. */
    contractId: { type: Schema.Types.ObjectId, ref: "Contract", default: null },
    deliveryDate: { type: String, required: true },
    lines: {
      type: [
        new Schema(
          {
            batchId: { type: Schema.Types.ObjectId, ref: "Batch", required: true },
            birds: { type: Number, required: true, min: 1 },
            weightGrams: { type: Number, default: 0, min: 0 },
            /** False when the weight is the batch's estimate: it can be weighed later. */
            weighed: { type: Boolean, default: true },
            priceKobo: { type: Number, required: true, min: 1 },
            pricing: { type: String, enum: PRICINGS, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    /** Eggs: trays of 30 at a price a tray, taken from egg stock when delivered. */
    eggLines: {
      type: [
        new Schema(
          {
            trays: { type: Number, required: true, min: 1 },
            priceKobo: { type: Number, required: true, min: 1 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    /** Day-old chicks the farm hatched, at a price a chick, taken from their stock when delivered. */
    chickLines: {
      type: [
        new Schema(
          {
            chicks: { type: Number, required: true, min: 1 },
            priceKobo: { type: Number, required: true, min: 1 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    deliveryKobo: { type: Number, default: 0, min: 0 },
    /** The phone's id for the request that booked it: sent again, it finds this order. */
    clientRequestId: { type: String, default: null },
    totalKobo: { type: Number, required: true, min: 0 },
    notes: { type: String, trim: true, default: "" },
    status: { type: String, enum: ORDER_STATUSES, default: "pending" },
    deliveredOn: { type: String, default: null },
    invoiceId: { type: Schema.Types.ObjectId, ref: "Invoice", default: null },
    /** Booked by the farm, or by the customer on the public order page. */
    source: { type: String, enum: ["farm", "online"], default: "farm" },
    /** Who ordered online and how to reach them, as they typed it. */
    contact: {
      type: new Schema(
        {
          name: { type: String, default: "" },
          phone: { type: String, default: "" },
          email: { type: String, default: "" },
          business: { type: String, default: "" },
          delivery: { type: Boolean, default: false },
          address: { type: String, default: "" },
        },
        { _id: false },
      ),
      default: null,
    },
    /** The online form's id for this order, so a second tap never books it twice. */
    requestId: { type: String, default: null },
  },
  { optimisticConcurrency: true },
);

schema.plugin(basePlugin, { level: "business", audit: { label: (o) => String(o.number) } });
schema.index(
  { businessId: 1, clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: "string" } } },
);
schema.index({ businessId: 1, number: 1 }, { unique: true });
schema.index({ businessId: 1, customerId: 1, status: 1 });
// The Sales list's pages: still to deliver by day, then the rest newest first.
schema.index({ businessId: 1, status: 1, deliveryDate: 1, number: 1 });
schema.index({ businessId: 1, "lines.batchId": 1, status: 1 });
// The Sales list sorted by total (by number, the unique index above serves it).
schema.index({ businessId: 1, totalKobo: 1, _id: 1 });
schema.index(
  { businessId: 1, requestId: 1 },
  { unique: true, partialFilterExpression: { requestId: { $type: "string" } } },
);

export type SalesOrder = InferSchemaType<typeof schema> & BusinessBase;
export const SalesOrderModel =
  (models.SalesOrder as Model<SalesOrder, object, SoftDeleteMethods>) ?? model("SalesOrder", schema);

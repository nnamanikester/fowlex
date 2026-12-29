import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type Base, basePlugin, type SoftDeleteMethods } from "./plugins/base";
import { MOVEMENT_TYPES } from "@/lib/inventory/stock";

/**
 * Units of an item coming in (opening stock, a purchase, a count that finds more) or going out
 * (usage, a count that finds less). Stock on hand and its value are replayed from these.
 */
const schema = new Schema({
  itemId: { type: Schema.Types.ObjectId, ref: "InventoryItem", required: true },
  type: { type: String, enum: MOVEMENT_TYPES, required: true },
  date: { type: String, required: true },
  quantity: { type: Number, required: true },
  unitCostKobo: { type: Number, default: null, min: 0 },
  /**
   * What the units cost in all, when that was given whole (a purchase's total, or a share of a bulk
   * purchase) rather than quantity × unit cost: stock's value then comes right to the kobo.
   */
  costKobo: { type: Number, default: null, min: 0 },
  /** A purchase's bulk line (src/lib/expenses/attach.ts): its cost is a share, re-shared as more is attached. */
  bulk: { type: Boolean, default: false },
  /** The batch the units went to, for usage charged to a batch. */
  batchId: { type: Schema.Types.ObjectId, ref: "Batch", default: null },
  /** A count's share (Phase 14.3): the first day of the use it shares, the count's day the last. */
  sharedFrom: { type: String, default: null },
  /** The record that made this movement: a daily log's feed, a purchase line. */
  source: {
    kind: {
      type: String,
      enum: ["daily-log", "purchase", "health", "sales-order", "egg-setting", "count", "farm-day", null],
      default: null,
    },
    id: { type: Schema.Types.ObjectId, default: null },
  },
  /**
   * Stock moved between two farms of the business: the same `id` on the movement out of one farm
   * and the movement into the other, and the farm at the other end. Deleting one deletes both.
   */
  transfer: {
    id: { type: Schema.Types.ObjectId, default: null },
    farmId: { type: Schema.Types.ObjectId, ref: "Farm", default: null },
  },
  notes: { type: String, trim: true, default: "" },
  /** The phone's id for the request that recorded it by hand: sent again, it finds this one. */
  clientRequestId: { type: String, default: null },
});

schema.plugin(basePlugin, { audit: { label: (m) => `${String(m.type)} ${String(m.quantity)}` } });
schema.index(
  { farmId: 1, clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: "string" } } },
);
schema.index({ farmId: 1, itemId: 1, date: 1 });
schema.index({ farmId: 1, batchId: 1 });
schema.index({ "transfer.id": 1 }, { partialFilterExpression: { "transfer.id": { $type: "objectId" } } });
// A daily log takes its feed off once. (A purchase can list one item on several lines.)
schema.index(
  { "source.kind": 1, "source.id": 1, itemId: 1 },
  { unique: true, partialFilterExpression: { "source.kind": "daily-log", deletedAt: null } },
);

export type StockMovement = InferSchemaType<typeof schema> & Base;
export const StockMovementModel =
  (models.StockMovement as Model<StockMovement, object, SoftDeleteMethods>) ?? model("StockMovement", schema);

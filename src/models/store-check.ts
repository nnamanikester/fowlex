import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type Base, basePlugin, type SoftDeleteMethods } from "./plugins/base";

/**
 * A count that found more gone than the birds could use (Phase 14.5): more feed than their intake
 * by more than the farm's margin, or charcoal with no chicks brooding. Sharing never hides feed
 * that walked away: it waits (`open`) for an owner to share it to the batches anyway (`shared`) or
 * record the extra as lost (`lost`), with a note.
 */
const schema = new Schema(
  {
    countId: { type: Schema.Types.ObjectId, ref: "StockCount", required: true },
    itemId: { type: Schema.Types.ObjectId, ref: "InventoryItem", required: true },
    kind: { type: String, enum: ["feed", "charcoal"], required: true },
    /** The count's day, and the first day the use covers. */
    date: { type: String, required: true },
    from: { type: String, required: true },
    /** In the item's own unit: what the count found used, what the birds could use, and the rest. */
    used: { type: Number, required: true, min: 0 },
    expected: { type: Number, required: true, min: 0 },
    extra: { type: Number, required: true, min: 0 },
    /** The margin over the birds' intake it was checked against, percent. */
    marginPct: { type: Number, required: true, min: 0 },
    status: { type: String, enum: ["open", "shared", "lost"], default: "open" },
    note: { type: String, trim: true, default: "" },
    decidedByName: { type: String, trim: true, default: "" },
    decidedAt: { type: Date, default: null },
  },
  { optimisticConcurrency: true },
);

schema.plugin(basePlugin, { audit: { label: (c) => `Store check ${String(c.date)}` } });
schema.index({ farmId: 1, status: 1, date: -1 });
schema.index({ farmId: 1, countId: 1, itemId: 1 }, { unique: true, partialFilterExpression: { deletedAt: null } });

export type StoreCheck = InferSchemaType<typeof schema> & Base;
export const StoreCheckModel =
  (models.StoreCheck as Model<StoreCheck, object, SoftDeleteMethods>) ?? model("StoreCheck", schema);

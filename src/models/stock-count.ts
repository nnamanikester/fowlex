import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type Base, basePlugin, type SoftDeleteMethods } from "./plugins/base";

/**
 * The store counted, item by item, by whoever walked it (often a farm hand): what they counted,
 * and what Fowlex expected then. Less than expected is what was used and is put right at once;
 * more waits (`waiting`) for an owner or manager to say where it came from. `createdBy` is who
 * counted.
 */
const schema = new Schema(
  {
    date: { type: String, required: true },
    /** The moment it was counted, on the phone (null: when it arrived): what was there then. */
    countedAt: { type: Date, default: null },
    countedByName: { type: String, trim: true, default: "" },
    lines: {
      type: [
        new Schema(
          {
            itemId: { type: Schema.Types.ObjectId, ref: "InventoryItem", required: true },
            counted: { type: Number, required: true, min: 0 },
            /** What Fowlex had on hand when it was counted. */
            expected: { type: Number, required: true },
            /**
             * Already put right in stock (Phase 14): less than expected is the use and applies the
             * moment it's counted; more waits for an owner or manager to say where it came from.
             */
            applied: { type: Boolean, default: false },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    status: { type: String, enum: ["waiting", "applied", "discarded"], default: "waiting" },
    /** Who checked it, and when: put right (applied) or thrown away. */
    decidedByName: { type: String, trim: true, default: "" },
    decidedAt: { type: Date, default: null },
    /** The phone's id for the request: a count sent again (back online) is kept once. */
    clientRequestId: { type: String, default: null },
  },
  { optimisticConcurrency: true },
);

schema.plugin(basePlugin, { audit: { label: (c) => `Store count ${String(c.date)}`, exclude: ["clientRequestId"] } });
schema.index(
  { farmId: 1, clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: "string" } } },
);
schema.index({ farmId: 1, status: 1, date: -1, _id: -1 });

export type StockCount = InferSchemaType<typeof schema> & Base;

export const StockCountModel =
  (models.StockCount as Model<StockCount, object, SoftDeleteMethods>) ?? model("StockCount", schema);

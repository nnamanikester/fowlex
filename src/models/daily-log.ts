import { type HydratedDocument, type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type Base, basePlugin, type SoftDeleteMethods } from "./plugins/base";

/**
 * One batch's day, or a week or a month logged together (`endDate`): birds that died, were
 * culled or left for sale, feed and water used, and an average weight when the birds were
 * weighed. Logs for a batch never cover the same day twice (Lagos calendar days). Feed in
 * kg, water in litres, weight in grams.
 */
const schema = new Schema(
  {
    batchId: { type: Schema.Types.ObjectId, ref: "Batch", required: true },
    date: { type: String, required: true },
    /** The last day a week's or month's log covers; null for a single day. */
    endDate: { type: String, default: null },
    deaths: { type: Number, default: 0, min: 0 },
    sick: { type: Number, default: 0, min: 0 },
    culls: { type: Number, default: 0, min: 0 },
    /** Birds taken for sale, on logs from before Sales kept them; new logs leave it at 0. */
    sold: { type: Number, default: 0, min: 0 },
    /** A breeder flock's cocks that died; deaths count the hens. */
    cockDeaths: { type: Number, default: 0, min: 0 },
    feedKg: { type: Number, default: 0, min: 0 },
    /** How the feed was counted: "kg", or "bags" (bags opened, and the open bag's level before and after). */
    feedSource: { type: String, enum: ["kg", "bags"], default: "kg" },
    feedBags: { type: Number, default: null, min: 0 },
    bagLeftBefore: { type: Number, default: null, min: 0, max: 1 },
    bagLeft: { type: Number, default: null, min: 0, max: 1 },
    feedType: { type: String, trim: true, default: "" },
    feedItemId: { type: Schema.Types.ObjectId, ref: "InventoryItem", default: null },
    waterLitres: { type: Number, default: null, min: 0 },
    avgWeightGrams: { type: Number, default: null, min: 0 },
    notes: { type: String, trim: true, default: "" },
    /** Other things used from stock, in each item's unit. */
    supplies: {
      type: [
        new Schema(
          {
            itemId: { type: Schema.Types.ObjectId, ref: "InventoryItem", required: true },
            quantity: { type: Number, required: true, min: 0 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    /** Layers: eggs collected (cracked ones too) and cracked, and good ones by size; null otherwise. */
    eggs: {
      type: new Schema(
        {
          collected: { type: Number, required: true, min: 0 },
          cracked: { type: Number, default: 0, min: 0 },
          sizes: {
            type: new Schema(
              {
                small: { type: Number, default: 0, min: 0 },
                medium: { type: Number, default: 0, min: 0 },
                large: { type: Number, default: 0, min: 0 },
                jumbo: { type: Number, default: 0, min: 0 },
              },
              { _id: false },
            ),
            default: null,
          },
        },
        { _id: false },
      ),
      default: null,
    },
    /** Which screen wrote it: the farm's day ("farm", Phase 20), or before it "simple" or "detailed". */
    entry: { type: String, enum: ["farm", "simple", "detailed"], default: "detailed" },
    /** What was seen when the birds weren't alright (the farm's day): "coughing", "droopy"… (`SIGNS`). */
    signs: { type: [String], default: [] },
    /** A photo of what was seen, uploaded with the farm's day. */
    photo: {
      type: new Schema({ url: { type: String, required: true }, name: { type: String, default: "" } }, { _id: false }),
      default: null,
    },
    /** The farm's day it belongs to (Phase 20); null for a batch logged on its own (the old way). */
    farmDayId: { type: Schema.Types.ObjectId, ref: "FarmDay", default: null },
    /** The phone's id for the request that created it: a resent log returns this one. */
    clientRequestId: { type: String, default: null },
  },
  { optimisticConcurrency: true },
);
schema.plugin(basePlugin, {
  audit: { label: (l) => `Log ${String(l.date)}`, exclude: ["clientRequestId"] },
});
schema.index({ batchId: 1, date: 1 }, { unique: true, partialFilterExpression: { deletedAt: null } });
schema.index(
  { farmId: 1, clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: "string" } } },
);
schema.index({ farmId: 1, date: -1 });

export type DailyLog = InferSchemaType<typeof schema> & Base;
export type DailyLogDocument = HydratedDocument<DailyLog, SoftDeleteMethods>;

export const DailyLogModel =
  (models.DailyLog as Model<DailyLog, object, SoftDeleteMethods>) ?? model("DailyLog", schema);

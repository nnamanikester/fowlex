import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { WALLET_MODES } from "./wallet";

const kobo = { type: Number, required: true };

/**
 * How Fowlex stood on one Lagos day, written by the daily billing job (src/lib/admin/snapshots.ts)
 * for the console's dashboard: monthly recurring revenue, paying businesses, trials, and the money
 * held for businesses, in the platform wallet and Fowlex's own. One per day and mode (test money
 * and live money are never mixed); writing the day again replaces it. Fowlex's, not a business's.
 */
const schema = new Schema(
  {
    /** The Lagos day it was taken, "YYYY-MM-DD". */
    day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    mode: { type: String, enum: WALLET_MODES, required: true },
    mrrKobo: kobo,
    paying: { type: Number, required: true },
    trials: { type: Number, required: true },
    heldKobo: kobo,
    platformKobo: kobo,
    oursKobo: kobo,
    /** When it was taken. */
    takenAt: { type: Date, required: true },
  },
  { timestamps: true },
);
schema.index({ day: 1, mode: 1 }, { unique: true });

export type MetricSnapshot = InferSchemaType<typeof schema>;
export const MetricSnapshotModel = (models.MetricSnapshot as Model<MetricSnapshot>) ?? model("MetricSnapshot", schema);

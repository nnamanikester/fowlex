import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

import { tenantGuard } from "./plugins/business";

/**
 * How much a business used one part of Fowlex on one day (src/lib/usage): a count of successful
 * requests to that part's APIs, and nothing else. No person, no record, no amount, no page: only
 * the business, the area (`USAGE_AREAS`), the Lagos day and the count, moved on by one atomic
 * `$inc`. Fowlex's own insight (the console's Feature usage), not audited; deleted with the
 * business's data; MongoDB drops a day's count after about 13 months.
 */
const schema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, ref: "Business", required: true },
    area: { type: String, required: true },
    /** The Lagos calendar day, yyyy-mm-dd. */
    day: { type: String, required: true },
    count: { type: Number, default: 0 },
    /** When the day's count was first made: what MongoDB expires it by. */
    at: { type: Date, required: true },
  },
  { versionKey: false },
);
schema.index({ businessId: 1, area: 1, day: 1 }, { unique: true });
schema.index({ day: 1, area: 1 });
schema.index({ at: 1 }, { expireAfterSeconds: 400 * 24 * 60 * 60 });
tenantGuard(schema);

export type FeatureUse = InferSchemaType<typeof schema> & { _id: Types.ObjectId };
export const FeatureUseModel = (models.FeatureUse as Model<FeatureUse>) ?? model("FeatureUse", schema);

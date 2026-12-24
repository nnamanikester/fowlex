import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

import { tenantGuard } from "./plugins/business";

/**
 * A day someone opened Fowlex in a business (plan step 12.5, src/lib/usage/opened.ts): one row per
 * business, account and Lagos day, written once by an upsert the first time that day their session
 * is read. Nothing else: no page, no record, no time beyond the day's first. Never on Fowlex's
 * support visits. Fowlex's own insight (how often owners come back, on the console), not audited;
 * deleted with the business's data; MongoDB drops a day after about 90 days.
 */
const schema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, ref: "Business", required: true },
    accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true },
    /** The Lagos calendar day, yyyy-mm-dd. */
    day: { type: String, required: true },
    /** When the day's row was made: what MongoDB expires it by. */
    at: { type: Date, required: true },
  },
  { versionKey: false },
);
schema.index({ businessId: 1, accountId: 1, day: 1 }, { unique: true });
schema.index({ businessId: 1, day: 1 });
schema.index({ at: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });
tenantGuard(schema);

export type ActivityDay = InferSchemaType<typeof schema> & { _id: Types.ObjectId };
export const ActivityDayModel = (models.ActivityDay as Model<ActivityDay>) ?? model("ActivityDay", schema);

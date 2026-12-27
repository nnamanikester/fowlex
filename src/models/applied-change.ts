import { model, models, Schema, type Model } from "mongoose";

/**
 * A change or removal sent from a phone's outbox that went through (src/lib/offline/once.ts):
 * `_id` is its request id, so the same change sent again is answered as done, never refused as
 * out of date. MongoDB drops it after 60 days. Platform bookkeeping: no business owns it, and it
 * holds nothing anyone recorded.
 */
const schema = new Schema(
  {
    _id: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false },
);
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type AppliedChange = { _id: string; expiresAt: Date };
export const AppliedChangeModel = (models.AppliedChange as Model<AppliedChange>) ?? model("AppliedChange", schema);

import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type BusinessBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";

/**
 * Something the money check found that the owner looked at and said is fine as it is (a count that
 * was a miscount, feed that was given, not bought): it isn't shown again. `key` names the record
 * and its state, so a change to it brings it back.
 */
const schema = new Schema({
  key: { type: String, required: true },
  note: { type: String, trim: true, default: "" },
});

schema.plugin(basePlugin, { level: "business", audit: { label: (c) => String(c.key) } });
schema.index({ businessId: 1, key: 1 }, { unique: true, partialFilterExpression: { deletedAt: null } });

export type CheckedRecord = InferSchemaType<typeof schema> & BusinessBase;
export const CheckedRecordModel =
  (models.CheckedRecord as Model<CheckedRecord, object, SoftDeleteMethods>) ?? model("CheckedRecord", schema);

import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

export const DATA_REQUEST_KINDS = ["export", "deletion"] as const;

/**
 * A business asking Fowlex for its data, or for its data to be deleted (plan step 7.9,
 * src/lib/admin/data-requests.ts): who asked and how, which member of staff handled it, when, and
 * what was done: an export of how many records, or the deletion it scheduled (whose own record,
 * DataDeletion, says how it went).
 *
 * Fowlex's own record, outside the wall between businesses, kept when the business's data is
 * deleted (KEPT_ON_DELETION) as the record that it was asked for. Each one is in the admin audit
 * log too.
 */
const schema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, ref: "Business", required: true },
    /** The business's name then, so the record reads after the business is gone. */
    businessName: { type: String, default: "" },
    kind: { type: String, enum: DATA_REQUEST_KINDS, required: true },
    /** Who asked, and how ("Ada Obi, owner, by email"). */
    requestedBy: { type: String, required: true, trim: true, maxlength: 200 },
    note: { type: String, default: "", trim: true, maxlength: 1000 },
    by: { type: Schema.Types.ObjectId, ref: "PlatformUser", default: null },
    byName: { type: String, default: "" },
    at: { type: Date, required: true },
    /** An export: records in it, by collection. */
    records: { type: Schema.Types.Mixed, default: null },
    /** A deletion: the DataDeletion it scheduled. */
    deletionId: { type: Schema.Types.ObjectId, ref: "DataDeletion", default: null },
  },
  { minimize: false },
);
schema.index({ at: -1 });
schema.index({ businessId: 1, at: -1 });
// The console's requests of one kind, newest first.
schema.index({ kind: 1, at: -1 });

export type DataRequest = InferSchemaType<typeof schema> & { _id: Types.ObjectId };
export const DataRequestModel = (models.DataRequest as Model<DataRequest>) ?? model("DataRequest", schema);

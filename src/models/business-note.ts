import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

/**
 * A private note Fowlex's staff keep on a business ("Owner prefers WhatsApp", "Agreed a call on
 * Friday"). Never shown to the business. Written once, never edited; each is also in the admin
 * audit log (notes.write). Deleted with the business's data.
 */
const schema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, ref: "Business", required: true },
    text: { type: String, required: true, trim: true, maxlength: 2000 },
    byId: { type: Schema.Types.ObjectId, ref: "PlatformUser", default: null },
    byName: { type: String, default: "" },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
schema.index({ businessId: 1, createdAt: -1 });

export type BusinessNote = InferSchemaType<typeof schema> & { _id: Types.ObjectId; createdAt: Date };
export const BusinessNoteModel = (models.BusinessNote as Model<BusinessNote>) ?? model("BusinessNote", schema);

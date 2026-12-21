import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

/**
 * A saved reply Fowlex's staff use in the Support inbox (src/lib/help/support-desk.ts): a title to
 * find it by and the words, with blanks filled in when it's used ({{name}}, {{business}},
 * {{number}}, {{agent}}). Fowlex's own, like plans: no business owns it. Staff with support.reply
 * add, change and remove them, each audited.
 */
const schema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 80 },
    body: { type: String, required: true, maxlength: 4000 },
    /** How often it's been used: the picker lists the most used first. */
    uses: { type: Number, default: 0 },
    createdByName: { type: String, default: "" },
    updatedByName: { type: String, default: "" },
  },
  { timestamps: true },
);
schema.index({ title: 1 }, { unique: true });
// Saved replies, the most used first.
schema.index({ uses: -1, title: 1 });

export type SupportMacro = InferSchemaType<typeof schema>;

export const SupportMacroModel = (models.SupportMacro as Model<SupportMacro>) ?? model("SupportMacro", schema);

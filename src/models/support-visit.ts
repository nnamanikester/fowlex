import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

/**
 * A member of Fowlex's staff looking at a business in the app as its owner sees it, to help
 * (src/lib/admin/impersonate.ts): who, why, read-only or allowed to change things, and for how long
 * (an hour at most). The session it opens checks this on every request, so ending it ends the
 * session at once. Each is in the admin audit log and in the business's own activity log.
 */
const schema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, ref: "Business", required: true },
    /** The membership the app is seen as: the business's owner. */
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    adminId: { type: Schema.Types.ObjectId, ref: "PlatformUser", required: true },
    adminName: { type: String, required: true },
    reason: { type: String, required: true, maxlength: 500 },
    /** Allowed to change things (impersonate.write); read-only otherwise. */
    write: { type: Boolean, default: false },
    startedAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    /** When its link was used: a link opens once. */
    openedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    endedBy: { type: String, default: "" },
  },
  { timestamps: true },
);
schema.index({ businessId: 1, startedAt: -1 });

export type SupportVisit = InferSchemaType<typeof schema> & { _id: Types.ObjectId };
export const SupportVisitModel = (models.SupportVisit as Model<SupportVisit>) ?? model("SupportVisit", schema);

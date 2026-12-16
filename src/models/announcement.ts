import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

export const ANNOUNCEMENT_KINDS = ["news", "notice"] as const;
export const AUDIENCES = ["everyone", "plan", "business"] as const;

/**
 * A message from Fowlex to businesses (src/lib/messages/service.ts): what's new, or a notice. It
 * shows in the app to everyone, to the businesses on one plan, or to one business, from `startsAt`
 * until `endsAt` (or until taken down, `endedAt`), to each person until they dismiss it; and is
 * emailed to the owners when asked (`emailOwners`, sent once: `emailedAt`).
 *
 * Fowlex's own, like plans: outside the wall between businesses (its audience names one, it isn't
 * one's), written on the console's Messages page and kept in the admin audit log.
 */
const schema = new Schema(
  {
    kind: { type: String, enum: ANNOUNCEMENT_KINDS, required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    audience: {
      type: new Schema(
        {
          kind: { type: String, enum: AUDIENCES, required: true },
          /** For a plan: its key ("growth"), so each version of it counts. */
          planKey: { type: String, default: null },
          /** For one business. */
          businessId: { type: Schema.Types.ObjectId, ref: "Business", default: null },
        },
        { _id: false },
      ),
      required: true,
    },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    emailOwners: { type: Boolean, default: false },
    emailedAt: { type: Date, default: null },
    /** How many owners it was emailed to. */
    emailedTo: { type: Number, default: 0 },
    by: { type: Schema.Types.ObjectId, ref: "PlatformUser", default: null },
    byName: { type: String, default: "" },
  },
  { timestamps: true },
);
schema.index({ startsAt: -1 });

export type Announcement = InferSchemaType<typeof schema> & { _id: Types.ObjectId };
export const AnnouncementModel = (models.Announcement as Model<Announcement>) ?? model("Announcement", schema);

/**
 * A person putting an announcement away: by their account, so it's gone for them in every business
 * they're in, once. Read back to show it no more.
 */
const dismissal = new Schema({
  announcementId: { type: Schema.Types.ObjectId, ref: "Announcement", required: true },
  accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true },
  at: { type: Date, required: true },
});
dismissal.index({ announcementId: 1, accountId: 1 }, { unique: true });
dismissal.index({ accountId: 1 });

export type AnnouncementDismissal = InferSchemaType<typeof dismissal> & { _id: Types.ObjectId };
export const AnnouncementDismissalModel =
  (models.AnnouncementDismissal as Model<AnnouncementDismissal>) ?? model("AnnouncementDismissal", dismissal);

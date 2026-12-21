import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

/**
 * A message email opened (its pixel loaded): once per message and person (`token`, a hash of who it
 * was sent to, so no address is kept), counted on the message (src/lib/messages/service.ts).
 */
const schema = new Schema(
  {
    announcementId: { type: Schema.Types.ObjectId, ref: "Announcement", required: true },
    token: { type: String, required: true },
  },
  { timestamps: true },
);
schema.index({ announcementId: 1, token: 1 }, { unique: true });

export type AnnouncementEmailOpen = InferSchemaType<typeof schema>;
export const AnnouncementEmailOpenModel =
  (models.AnnouncementEmailOpen as Model<AnnouncementEmailOpen>) ?? model("AnnouncementEmailOpen", schema);

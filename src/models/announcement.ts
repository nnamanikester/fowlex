import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

export const ANNOUNCEMENT_KINDS = ["news", "notice"] as const;
/** Which businesses it's for: every one, those on some plans, those with a farm in some states, or named ones. */
export const AUDIENCES = ["everyone", "plans", "states", "businesses"] as const;
/** Who in those businesses sees it: the owners, or everyone on the team. */
export const AUDIENCE_PEOPLE = ["owners", "everyone"] as const;
/** At most this many slides in a What's new. */
export const MAX_SLIDES = 6;

const picture = new Schema(
  {
    /** The app address it's shown from (/api/public/messages/images/<id>), kept in Vercel Blob. */
    url: { type: String, required: true },
    /** What it shows, for screen readers. */
    alt: { type: String, default: "", maxlength: 200 },
  },
  { _id: false },
);

/** One slide of a What's new: a picture, a short title, a line or two. */
const slide = new Schema(
  {
    image: { type: picture, default: null },
    title: { type: String, required: true, trim: true, maxlength: 80 },
    body: { type: String, default: "", trim: true, maxlength: 400 },
  },
  { _id: false },
);

/**
 * A message from Fowlex to businesses (src/lib/messages/service.ts):
 * - **What's new** (`news`): slides, each with a picture, a title and a line or two, shown once in
 *   a sheet the person swipes through (src/components/messages/whats-new.tsx);
 * - a **notice**: a calm banner with an optional picture and a link
 *   (src/components/messages/notice-banner.tsx).
 *
 * It's a draft until published (`publishedAt`); then it shows from `startsAt` until `endsAt` (or
 * until taken down, `endedAt`) to the people `audience` names, each until they put it away; and is
 * emailed to them when asked (`email`, sent once: `emailedAt`). Each person's seeing, putting away
 * and clicking is an `AnnouncementReceipt`.
 *
 * Fowlex's own, like plans: outside the wall between businesses, written on the console's Messages
 * page and kept in the admin audit log.
 */
const schema = new Schema(
  {
    kind: { type: String, enum: ANNOUNCEMENT_KINDS, required: true },
    /** What it's called in the console, and the notice's (or the email's) heading. */
    title: { type: String, required: true, trim: true, maxlength: 120 },
    /** A notice's words, and the email's. */
    body: { type: String, default: "", trim: true, maxlength: 2000 },
    /** A What's new's slides, in order. */
    slides: { type: [slide], default: [] },
    /** A notice's picture. */
    image: { type: picture, default: null },
    /** Where a notice's link goes: a path in the app, or an https address. */
    link: {
      type: new Schema(
        { label: { type: String, required: true, maxlength: 40 }, href: { type: String, required: true } },
        { _id: false },
      ),
      default: null,
    },
    audience: {
      type: new Schema(
        {
          kind: { type: String, enum: AUDIENCES, required: true },
          /** For plans: their keys ("growth"), so each version counts. */
          planKeys: { type: [String], default: [] },
          /** For states: as farms name them ("Lagos"). */
          states: { type: [String], default: [] },
          businessIds: { type: [{ type: Schema.Types.ObjectId, ref: "Business" }], default: [] },
          people: { type: String, enum: AUDIENCE_PEOPLE, default: "everyone" },
        },
        { _id: false },
      ),
      required: true,
    },
    /** Null while it's a draft. */
    publishedAt: { type: Date, default: null },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    /** Emailed to the same people when it starts. */
    email: { type: Boolean, default: false },
    emailedAt: { type: Date, default: null },
    /** How many it was emailed to, and how many opened it. */
    emailedTo: { type: Number, default: 0 },
    emailsOpened: { type: Number, default: 0 },
    /** The message it was made from, when duplicated. */
    copiedFrom: { type: Schema.Types.ObjectId, ref: "Announcement", default: null },
    by: { type: Schema.Types.ObjectId, ref: "PlatformUser", default: null },
    byName: { type: String, default: "" },
  },
  { timestamps: true },
);
schema.index({ startsAt: -1 });
schema.index({ publishedAt: 1, endedAt: 1, startsAt: 1 });

export type Announcement = InferSchemaType<typeof schema> & { _id: Types.ObjectId };
export const AnnouncementModel = (models.Announcement as Model<Announcement>) ?? model("Announcement", schema);

/**
 * What one person did with one message, once each: when they first saw it, put it away, and
 * clicked its link. By account, so putting it away holds in every business they're in.
 */
const receipt = new Schema({
  announcementId: { type: Schema.Types.ObjectId, ref: "Announcement", required: true },
  accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true },
  seenAt: { type: Date, default: null },
  dismissedAt: { type: Date, default: null },
  clickedAt: { type: Date, default: null },
});
receipt.index({ announcementId: 1, accountId: 1 }, { unique: true });
receipt.index({ accountId: 1 });

export type AnnouncementReceipt = InferSchemaType<typeof receipt> & { _id: Types.ObjectId };
export const AnnouncementReceiptModel =
  (models.AnnouncementReceipt as Model<AnnouncementReceipt>) ?? model("AnnouncementReceipt", receipt);

/**
 * A person putting a message away, from before receipts (7.8): read only by the migration that
 * moves them into receipts (2026-12-30-messages).
 */
const dismissal = new Schema({
  announcementId: { type: Schema.Types.ObjectId, ref: "Announcement", required: true },
  accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true },
  at: { type: Date, required: true },
});
export const AnnouncementDismissalModel =
  (models.AnnouncementDismissal as Model<InferSchemaType<typeof dismissal>>) ??
  model("AnnouncementDismissal", dismissal);

import { type HydratedDocument, type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type BusinessBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";

import { SUPPORT_PRIORITIES, SUPPORT_STATUSES, SUPPORT_TOPICS } from "@/lib/help/support-topics";

export {
  SUPPORT_PRIORITIES,
  type SupportPriority,
  SUPPORT_STATUSES,
  SUPPORT_TOPIC_KEYS,
  SUPPORT_TOPICS,
  type SupportStatus,
  type SupportTopic,
} from "@/lib/help/support-topics";

const message = new Schema(
  {
    /** Who wrote it: the person who asked, or Fowlex's staff. */
    from: { type: String, enum: ["person", "staff"], required: true },
    byName: { type: String, default: "" },
    text: { type: String, required: true, maxlength: 4000 },
    at: { type: Date, default: () => new Date() },
  },
  { _id: true },
);

/**
 * A question someone in a business sent Fowlex from the app's Help (src/lib/help/support.ts), with
 * where they were and what they were on attached so nobody has to ask: their account, the business,
 * their role, its plan, the page, the app's version and their browser. Fowlex's staff answer it in
 * the console's Support inbox (support.reply, src/lib/help/support-admin.ts); each reply is emailed
 * to the person and kept in `messages`, which the person reads under Help → Your messages.
 *
 * The business's record (tenant-guarded, deleted with its data), but not its books: it's a
 * person's private message to Fowlex, so it isn't in the business's audit log; every change staff
 * make to it is in the admin audit log.
 */
const schema = new Schema({
  /** "SUP-000123": what the person and staff call it. */
  number: { type: String, required: true },
  accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  name: { type: String, default: "" },
  email: { type: String, default: "" },
  role: { type: String, default: "" },
  businessName: { type: String, default: "" },
  plan: { key: { type: String, default: "" }, name: { type: String, default: "" } },
  /** The page they were on when they asked (a path in the app). */
  page: { type: String, default: "", maxlength: 300 },
  topic: { type: String, enum: Object.keys(SUPPORT_TOPICS), required: true },
  /** Their screenshot, kept with the business's uploads (src/lib/uploads.ts). */
  screenshot: { type: new Schema({ id: String, name: String }, { _id: false }), default: null },
  appVersion: { type: String, default: "" },
  userAgent: { type: String, default: "", maxlength: 300 },
  status: { type: String, enum: SUPPORT_STATUSES, default: "open" },
  /** Who at Fowlex is on it. */
  assignee: {
    type: new Schema({ id: Schema.Types.ObjectId, name: String }, { _id: false }),
    default: null,
  },
  /** The question, then each reply either way. */
  messages: { type: [message], default: [] },
  /** Staff's own notes, never shown to the person. */
  notes: {
    type: [{ byName: { type: String, default: "" }, text: { type: String, maxlength: 2000 }, at: Date }],
    default: [],
  },
  lastMessageAt: { type: Date, default: () => new Date() },
  resolvedAt: { type: Date, default: null },
  /** How soon it needs an answer (src/lib/help/sla.ts): urgent, high, normal or low. */
  priority: { type: String, enum: SUPPORT_PRIORITIES, default: "normal" },
  /** Staff's own labels, lowercase ("paystack", "bug"). */
  tags: { type: [String], default: [] },
  /** When Fowlex first answered; null until then. */
  firstResponseAt: { type: Date, default: null },
  /**
   * When it became Fowlex's turn to answer: the person's last message while it's open, so the
   * reply timer runs from there. Null when it's the person's turn or it's resolved.
   */
  awaitingSince: { type: Date, default: null },
  /** Which staff have read it, and when: newer messages from the person make it unread again. */
  seenBy: {
    type: [new Schema({ adminId: Schema.Types.ObjectId, at: Date }, { _id: false })],
    default: [],
  },
  /** When the person last read the conversation in the app: Fowlex's replies after it are new to them. */
  personSeenAt: { type: Date, default: null },
  /** The request id of a message sent from a phone's outbox: sent again, it's the same message. */
  clientRequestId: { type: String, default: null },
});
schema.plugin(basePlugin, { level: "business", audit: false });
schema.index({ status: 1, lastMessageAt: -1 });
schema.index({ status: 1, "assignee.id": 1, awaitingSince: 1 });
schema.index({ businessId: 1, accountId: 1, createdAt: -1 });
/** A person's own conversations, newest first (Help → Your messages). */
schema.index({ businessId: 1, accountId: 1, lastMessageAt: -1, _id: -1 });
// A business's messages, newest first (the console's timeline of the business).
schema.index({ businessId: 1, createdAt: -1 });
schema.index({ number: 1 }, { unique: true });
schema.index(
  { businessId: 1, clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: "string" } } },
);

export type SupportRequest = InferSchemaType<typeof schema> & BusinessBase;
export type SupportRequestDocument = HydratedDocument<SupportRequest, SoftDeleteMethods>;

export const SupportRequestModel =
  (models.SupportRequest as Model<SupportRequest, object, SoftDeleteMethods>) ??
  model<SupportRequest, Model<SupportRequest, object, SoftDeleteMethods>>("SupportRequest", schema);

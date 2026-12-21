import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

export const EMAIL_STATUSES = ["sent", "outbox", "failed", "delivered", "bounced", "complained"] as const;

/**
 * Each email Fowlex sends (src/lib/email.ts): to whom, about what, and how it went: sent to
 * Resend (or kept in the outbox without a key), refused, then delivered, bounced or marked as spam
 * as Resend reports (/api/webhooks/resend). Its body isn't kept. Kept 90 days.
 */
const schema = new Schema(
  {
    to: { type: String, required: true },
    subject: { type: String, default: "" },
    status: { type: String, enum: EMAIL_STATUSES, required: true },
    /** Resend's id for it, to match its delivery reports. */
    providerId: { type: String, default: null },
    error: { type: String, default: "" },
    at: { type: Date, required: true },
    /** When Resend last reported on it. */
    reportedAt: { type: Date, default: null },
  },
  { minimize: false },
);
schema.index({ at: -1 });
// The console's email log narrowed to a status, newest first.
schema.index({ status: 1, at: -1 });
schema.index({ providerId: 1 }, { sparse: true });
schema.index({ at: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60, name: "expires" });

export type EmailLog = InferSchemaType<typeof schema> & { _id: Types.ObjectId };
export const EmailLogModel = (models.EmailLog as Model<EmailLog>) ?? model("EmailLog", schema);

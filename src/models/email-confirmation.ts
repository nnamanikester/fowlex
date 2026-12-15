import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type Base, basePlugin, type SoftDeleteMethods } from "./plugins/base";

/**
 * Proof an email is someone's (src/lib/onboarding/email.ts): a six-digit code and a link, sent
 * together, either of which confirms it. Only their SHA-256 is stored; it works once, for 30
 * minutes, and five wrong codes spend it. For the address it was sent to, so changing the email
 * leaves it behind.
 *
 * A secret with a short life: not audited (confirming is logged as an event); MongoDB drops it a
 * day after it expires. An account's, so no business owns it.
 */
const schema = new Schema({
  accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  codeHash: { type: String, required: true },
  tokenHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true },
  tries: { type: Number, default: 0 },
  usedAt: { type: Date, default: null },
});
schema.plugin(basePlugin, { level: "none", audit: false });
schema.index({ accountId: 1, createdAt: -1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

export type EmailConfirmation = InferSchemaType<typeof schema> & Omit<Base, "farmId" | "businessId">;

export const EmailConfirmationModel =
  (models.EmailConfirmation as Model<EmailConfirmation, object, SoftDeleteMethods>) ??
  model("EmailConfirmation", schema);

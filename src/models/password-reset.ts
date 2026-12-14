import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type Base, basePlugin, type SoftDeleteMethods } from "./plugins/base";

/**
 * A forgot-password link, for an account (so for every business it signs in to). Only the SHA-256
 * of its token is stored, so a database leak can't be used to reset anyone's password. Single use;
 * MongoDB drops it a day after it expires.
 */
const schema = new Schema({
  accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true },
  usedAt: { type: Date, default: null },
});
// Reset tokens are secrets with a one-hour life: not audited (the reset is logged as an event). An
// account's, so no business owns it.
schema.plugin(basePlugin, { level: "none", audit: false });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

export type PasswordReset = InferSchemaType<typeof schema> & Omit<Base, "farmId" | "businessId">;

export const PasswordResetModel =
  (models.PasswordReset as Model<PasswordReset, object, SoftDeleteMethods>) ?? model("PasswordReset", schema);

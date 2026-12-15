import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

import { type Base, basePlugin, type SoftDeleteMethods } from "./plugins/base";

export const CODE_PURPOSES = ["withdraw", "approve", "bank", "pin", "settings"] as const;
export type CodePurpose = (typeof CODE_PURPOSES)[number];

/**
 * A two-step code sent to someone (src/lib/wallets/security.ts): six digits by email, for one
 * thing (`purpose`) one membership (`userId`) is doing. Only its SHA-256 is stored; it works once,
 * for 10 minutes, and five wrong tries spend it. `usedFor` is the request it was used for, so the
 * same request sent twice (a double tap) isn't refused for reusing it.
 *
 * A secret with a 10-minute life: not audited; MongoDB drops it a day after it expires. Kept by
 * membership, like a reset link is by account, so no business's query reaches it.
 */
const schema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  purpose: { type: String, enum: CODE_PURPOSES, required: true },
  codeHash: { type: String, required: true },
  expiresAt: { type: Date, required: true },
  tries: { type: Number, default: 0 },
  usedAt: { type: Date, default: null },
  usedFor: { type: String, default: null },
});
schema.plugin(basePlugin, { level: "none", audit: false });
schema.index({ userId: 1, purpose: 1, createdAt: -1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

export type VerificationCode = InferSchemaType<typeof schema> & Omit<Base, "farmId" | "businessId">;
export type VerificationCodeDoc = VerificationCode & { _id: Types.ObjectId; createdAt: Date };

export const VerificationCodeModel =
  (models.VerificationCode as Model<VerificationCode, object, SoftDeleteMethods>) ?? model("VerificationCode", schema);

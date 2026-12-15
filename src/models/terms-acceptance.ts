import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type Base, basePlugin, type SoftDeleteMethods } from "./plugins/base";

/**
 * Someone agreeing to Fowlex's terms of service and privacy policy: which version of each
 * (src/lib/legal.ts), when, and from where. One per agreement, never changed: a new version of
 * the terms is agreed to with a new record. An account's, so no business owns it; the record is
 * itself the evidence, so it isn't audited.
 */
const schema = new Schema({
  accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true, index: true, immutable: true },
  termsVersion: { type: String, required: true, immutable: true },
  privacyVersion: { type: String, required: true, immutable: true },
  acceptedAt: { type: Date, required: true, immutable: true },
  ip: { type: String, default: "", immutable: true },
  userAgent: { type: String, default: "", immutable: true },
});
schema.plugin(basePlugin, { level: "none", audit: false });

export type TermsAcceptance = InferSchemaType<typeof schema> & Omit<Base, "farmId" | "businessId">;

export const TermsAcceptanceModel =
  (models.TermsAcceptance as Model<TermsAcceptance, object, SoftDeleteMethods>) ?? model("TermsAcceptance", schema);

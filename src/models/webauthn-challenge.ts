import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

import { PASSKEY_OWNERS } from "./passkey";

/** What a challenge was made for: adding a passkey, or signing in with one. */
export const CHALLENGE_PURPOSES = ["register", "authenticate"] as const;

/**
 * A WebAuthn challenge (src/lib/webauthn): random bytes the browser's passkey signs. It works once
 * (taken out of the collection in the same step that checks it) and for five minutes; MongoDB drops
 * it when it expires. `ownerId` is who it's for when known (adding a passkey, or the second step);
 * null for a sign-in where the passkey says who.
 */
const schema = new Schema({
  challenge: { type: String, required: true, unique: true },
  purpose: { type: String, enum: CHALLENGE_PURPOSES, required: true },
  ownerType: { type: String, enum: PASSKEY_OWNERS, required: true },
  ownerId: { type: Schema.Types.ObjectId, default: null },
  rpId: { type: String, required: true },
  expiresAt: { type: Date, required: true },
});
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type WebAuthnChallenge = InferSchemaType<typeof schema> & { _id: Types.ObjectId };
export const WebAuthnChallengeModel =
  (models.WebAuthnChallenge as Model<WebAuthnChallenge>) ?? model("WebAuthnChallenge", schema);

import { type HydratedDocument, type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { ADMIN_ROLES, type AdminRole } from "@/lib/admin/permissions";

export { ADMIN_ROLES, type AdminRole };

/**
 * Someone on Fowlex's own staff, who signs in to the admin console at admin.fowlex.com. Not a
 * business's person (Account and User): no business owns one, so it sits outside the wall between
 * businesses, and a business login never opens the console.
 *
 * Signing in takes the password and an authenticator code, always. The authenticator secret is
 * kept encrypted (ADMIN_TOTP_KEY, src/lib/admin/secrets.ts); the password hash, the secret and the
 * recovery codes' hashes are never selected unless a query asks for them.
 */
const schema = new Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true, unique: true },
    name: { type: String, required: true, trim: true },
    passwordHash: { type: String, select: false, default: null },
    /** Set for a one-time password (a new member, from `yarn admin:create` or Staff): changed at first sign-in. */
    mustChangePassword: { type: Boolean, default: false },
    role: { type: String, enum: ADMIN_ROLES, required: true, default: "read_only" },
    status: { type: String, enum: ["active", "disabled"], default: "active" },
    /** The authenticator secret, encrypted. Set while enrolling; in use once `totpEnabledAt` is. */
    totpSecret: { type: String, select: false, default: null },
    /** When setting up began: the same secret is offered for ten minutes, then a new one. */
    totpStartedAt: { type: Date, default: null },
    totpEnabledAt: { type: Date, default: null },
    /** The time step of the last code accepted: that code, and any older, can't be used again. */
    totpLastStep: { type: Number, default: -1 },
    /** Hashes of the recovery codes not yet used. */
    recoveryCodeHashes: { type: [String], select: false, default: [] },
    failedLogins: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    /** Bumped to end every session at once (turned off, authenticator reset, password changed). */
    sessionVersion: { type: Number, default: 0 },
    lastLoginAt: { type: Date, default: null },
    /**
     * The withdrawal PIN for Fowlex's own withdrawal (treasury.withdraw): six digits, a bcrypt hash,
     * never selected unless asked for; locked 30 minutes after five wrong tries.
     */
    withdrawalPinHash: { type: String, select: false, default: null },
    pinFailedTries: { type: Number, default: 0 },
    pinLockedUntil: { type: Date, default: null },
  },
  { timestamps: true },
);
// The Staff page: active first, then by name.
schema.index({ status: 1, name: 1 });

export type PlatformUser = InferSchemaType<typeof schema>;
export type PlatformUserDocument = HydratedDocument<PlatformUser>;

export const PlatformUserModel = (models.PlatformUser as Model<PlatformUser>) ?? model("PlatformUser", schema);

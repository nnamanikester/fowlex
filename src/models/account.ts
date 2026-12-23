import { type HydratedDocument, type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { UserModel } from "./user";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";

/**
 * A person who signs in to Fowlex: one per email, whichever businesses they work in. Their
 * password, sign-in lockout and sessions live here; what they may do in each business is their
 * membership there (User). The password hash is never selected unless a query asks for it with
 * `.select("+passwordHash")`.
 *
 * The platform's own record: no business owns it, so it sits outside the wall between businesses.
 * What happens to it (sign-ins, password resets) is logged as events in each business it belongs to.
 */
const schema = new Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true, unique: true },
    name: { type: String, required: true, trim: true },
    passwordHash: { type: String, select: false, default: null },
    /** Their phone, international form ("+2348031234567"), from signing up; empty when not given. */
    phone: { type: String, trim: true, default: "" },
    /**
     * When they proved the email is theirs (the code or link it was sent). Null while it isn't
     * confirmed (someone who just signed up); missing on accounts that came by an emailed invite or
     * from before sign-up, which proved it the way they came (see emailConfirmed()).
     */
    emailConfirmedAt: { type: Date },
    /** Turned off for the whole platform; each business turns its own membership off instead. */
    status: { type: String, enum: ["active", "disabled"], default: "active" },
    /** Bumped to end every session in every business at once (a password reset, turned off, sign out everywhere). */
    sessionVersion: { type: Number, default: 0 },
    failedLogins: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    /**
     * The first time they opened Fowlex from a phone's home screen (added as an app): a fact the
     * app reports when it finds itself running that way, never a click. Ticks "Add Fowlex to your
     * home screen" on the getting-started card and stops the nudges. Null until then.
     */
    homeScreenAt: { type: Date, default: null },
    /**
     * Two-step sign-in (src/lib/auth/two-step.ts). The authenticator app's secret, encrypted
     * (src/lib/admin/secrets.ts), set while setting it up and in use once `totpEnabledAt` is; the
     * time step of the last code taken (it can't be used again); and the backup codes' hashes, each
     * spent once. Passkeys are kept apart (Passkey). None of the secrets is selected unless asked for.
     */
    totpSecret: { type: String, select: false, default: null },
    totpStartedAt: { type: Date, default: null },
    totpEnabledAt: { type: Date, default: null },
    totpLastStep: { type: Number, default: -1 },
    backupCodeHashes: { type: [String], select: false, default: [] },
    /**
     * For someone who must use two-step (owners and finance) and hasn't set it up: until when they
     * may still say "Not now" (set the first time they're asked). Null until then.
     */
    twoStepGraceUntil: { type: Date, default: null },
    /**
     * Their photo (My account): a small square image, shrunk in the browser first (at most
     * PHOTO_MAX_BYTES), kept here as bytes and never selected unless asked for. `photoAt` says when
     * it was set (null: none), so a page can ask for the new one.
     */
    photo: { type: Buffer, select: false, default: null },
    photoType: { type: String, default: null },
    photoAt: { type: Date, default: null },
    /**
     * Their phone notifications (src/lib/notify, My account): which they want, and the quiet hours
     * nothing is sent in ("HH:MM", read in the business's own time). Daily log reminders are on until
     * they turn them off; nothing is sent until a phone has allowed notifications (PushDevice).
     */
    notify: {
      log: { type: Boolean, default: true },
      quietFrom: { type: String, default: "21:00" },
      quietTo: { type: String, default: "06:00" },
      /** The Monday email with the farm's week (12.4): null follows the role (owners yes, managers no). */
      weekly: { type: Boolean, default: null },
    },
  },
  { timestamps: true },
);

// The name is copied onto each membership, so team lists and emails read it there: kept in step.
schema.pre("save", function () {
  this.$locals.renamed = !this.isNew && this.isModified("name");
});
schema.post("save", async function () {
  if (!this.$locals.renamed) return;
  await UserModel.updateMany(
    { accountId: this._id },
    { $set: { name: this.name } },
    { ...ALL_BUSINESSES, session: this.$session() ?? undefined },
  );
});

export type Account = InferSchemaType<typeof schema>;

/**
 * Whether the account's email is proven: confirmed by code or link, or never in question (an
 * account made from an emailed invite, or before sign-up existed). Only someone who signed up
 * and hasn't confirmed yet (null) isn't.
 */
export const emailConfirmed = (account: { emailConfirmedAt?: Date | null }) => account.emailConfirmedAt !== null;
export type AccountDocument = HydratedDocument<Account>;

export const AccountModel = (models.Account as Model<Account>) ?? model("Account", schema);

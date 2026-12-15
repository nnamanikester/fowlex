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
    /** Bumped to end every session in every business at once (a password reset, turned off). */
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

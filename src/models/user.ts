import { type HydratedDocument, type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type BusinessBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";
import { ROLES } from "@/lib/auth/permissions";

/**
 * Someone's place in a business: their membership. One sign-in (an Account) may belong to several
 * businesses, with one membership in each: a partner, a manager, farm staff, or a customer (portal
 * only). It keeps its old name, so everything that names a person (`createdBy`, a customer's
 * login, the audit log's actors) still points here.
 *
 * Their role is the same on every farm they work on: every working farm of the business
 * (`allFarms`, new farms included), or the ones in `farmIds`. Customers work on none.
 *
 * `name` and `email` are copies of the account's, kept in step with it, so team lists and emails
 * read them here.
 */
const schema = new Schema({
  accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true, immutable: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  name: { type: String, required: true, trim: true },
  role: { type: String, enum: ROLES, required: true },
  allFarms: { type: Boolean, default: false },
  farmIds: { type: [{ type: Schema.Types.ObjectId, ref: "Farm" }], default: [] },
  status: { type: String, enum: ["active", "disabled"], default: "active" },
  /** Bumped to end this membership's sessions at once (its role, farms or status changed). */
  sessionVersion: { type: Number, default: 0 },
  /** Notifications: what happened after this is new to them. */
  activitySeenAt: { type: Date, default: null },
});
schema.plugin(basePlugin, {
  level: "business",
  audit: {
    label: (u) => `${u.name} (${u.email})`,
    // Bookkeeping that changes on its own: not worth a row.
    exclude: ["sessionVersion", "activitySeenAt"],
  },
});
// One membership per person per business; a person's businesses are found by their account.
// (Partial: a user from before accounts has none until the accounts migration gives it one.)
schema.index(
  { businessId: 1, accountId: 1 },
  { unique: true, partialFilterExpression: { accountId: { $exists: true } } },
);
schema.index({ accountId: 1 });
schema.index({ businessId: 1, email: 1 });

export type User = InferSchemaType<typeof schema> & BusinessBase;
export type UserDocument = HydratedDocument<User, SoftDeleteMethods>;

export const UserModel = (models.User as Model<User, object, SoftDeleteMethods>) ?? model("User", schema);

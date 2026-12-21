import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

/**
 * One signed-in device (src/lib/auth/devices.ts): a session cookie names it (`sid`), and the
 * session holds only while it isn't ended. The person sees each one on their Security page (which
 * browser, when it signed in, when it was last used) and can sign it out, or every other one.
 * The account's, so no business owns it; MongoDB drops it when the session would have run out.
 */
const schema = new Schema({
  /** A person in the app: their account, and the membership the session opened. */
  accountId: { type: Schema.Types.ObjectId, ref: "Account", default: null },
  userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  /** Or a member of Fowlex's staff, signed in to the console. */
  adminId: { type: Schema.Types.ObjectId, ref: "PlatformUser", default: null },
  /** The browser's user agent, cut short: what the list names the device by. */
  userAgent: { type: String, default: "" },
  /** How they signed in: a password alone, a password and a second step, or a passkey. */
  method: { type: String, enum: ["password", "two-step", "passkey"], default: "password" },
  createdAt: { type: Date, required: true },
  lastSeenAt: { type: Date, required: true },
  endedAt: { type: Date, default: null },
  expiresAt: { type: Date, required: true },
});
schema.index({ accountId: 1, endedAt: 1 });
schema.index({ adminId: 1, endedAt: 1 }, { partialFilterExpression: { adminId: { $type: "objectId" } } });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type DeviceSession = InferSchemaType<typeof schema> & { _id: Types.ObjectId };
export const DeviceSessionModel = (models.DeviceSession as Model<DeviceSession>) ?? model("DeviceSession", schema);

import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

import { type BusinessBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";

/**
 * Someone's withdrawal PIN in one business (their membership, `userId`): six digits, stored only as
 * a bcrypt hash (the password hasher), never selected unless asked for. Five wrong tries in a row
 * lock it for 30 minutes. `devices` are the devices (a hash of the browser) they set it on or
 * withdrew from: a withdrawal from any other pauses for Fowlex's review.
 *
 * A secret: not audited (setting or resetting it is logged as an event in the business's log).
 */
const schema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  pinHash: { type: String, required: true, select: false },
  failedTries: { type: Number, default: 0 },
  lockedUntil: { type: Date, default: null },
  setAt: { type: Date, required: true },
  devices: { type: [String], default: [] },
});
schema.plugin(basePlugin, { level: "business", audit: false });
schema.index({ businessId: 1, userId: 1 }, { unique: true });

export type WithdrawalPin = InferSchemaType<typeof schema> & BusinessBase;
export type WithdrawalPinDoc = WithdrawalPin & { _id: Types.ObjectId };

export const WithdrawalPinModel =
  (models.WithdrawalPin as Model<WithdrawalPin, object, SoftDeleteMethods>) ?? model("WithdrawalPin", schema);

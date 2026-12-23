import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

/**
 * A phone or browser that allowed Fowlex's notifications (src/lib/notify): the person's account, the
 * browser's push subscription (its endpoint and keys), which browser it is, and when it was last
 * sent to. The account's, so no business owns it (one person in two businesses gets both farms'
 * reminders on the same phone). A subscription the browser has dropped is removed on the next send.
 */
const schema = new Schema({
  accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true },
  endpoint: { type: String, required: true },
  keys: {
    p256dh: { type: String, required: true },
    auth: { type: String, required: true },
  },
  /** The browser's user agent, cut short: what My account names the device by. */
  userAgent: { type: String, default: "" },
  createdAt: { type: Date, required: true },
  lastSentAt: { type: Date, default: null },
});
// One row per subscription wherever it came from (a phone passed to someone else moves with them).
schema.index({ endpoint: 1 }, { unique: true });
schema.index({ accountId: 1 });

export type PushDevice = InferSchemaType<typeof schema> & { _id: Types.ObjectId };
export const PushDeviceModel = (models.PushDevice as Model<PushDevice>) ?? model("PushDevice", schema);

import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

/**
 * A daily log reminder already sent (src/lib/notify/log-reminders.ts): one per farm, day and stage,
 * claimed before anything is sent, so runs that overlap or repeat send each once. Fowlex's own
 * bookkeeping: dropped a week on.
 */
const schema = new Schema({
  /** `log:<farmId>:<yyyy-mm-dd>:<stage>`. */
  _id: { type: String, required: true },
  sentAt: { type: Date, required: true },
});
schema.index({ sentAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });

export type ReminderSent = InferSchemaType<typeof schema>;
export const ReminderSentModel = (models.ReminderSent as Model<ReminderSent>) ?? model("ReminderSent", schema);

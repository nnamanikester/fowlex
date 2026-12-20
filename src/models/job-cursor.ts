import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

/**
 * Where a scheduled job's run across businesses got to (src/lib/tenancy/jobs.ts): the job, the day
 * it runs for, which of its passes across businesses, and the last business done. A run that ran
 * out of time carries on from here (the follow-up it starts itself, or the next run that day).
 * Fowlex's own bookkeeping: dropped a week after it was last moved.
 */
const schema = new Schema({
  /** `<job>:<pass>:<day>`. */
  _id: { type: String, required: true },
  after: { type: Schema.Types.ObjectId, default: null },
  updatedAt: { type: Date, required: true },
});
schema.index({ updatedAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });

export type JobCursor = InferSchemaType<typeof schema>;
export const JobCursorModel = (models.JobCursor as Model<JobCursor>) ?? model("JobCursor", schema);

import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

/**
 * One run of a scheduled job (src/lib/operations/jobs.ts): which, how it was started (Vercel's
 * schedule, or a member of Fowlex's staff from the console), when, whether it went through, what it
 * returned, and why not. Fowlex's own bookkeeping, kept 90 days.
 */
const schema = new Schema(
  {
    job: { type: String, required: true },
    trigger: { type: String, enum: ["schedule", "console"], required: true },
    byName: { type: String, default: "" },
    startedAt: { type: Date, required: true },
    endedAt: { type: Date, default: null },
    ok: { type: Boolean, default: null },
    result: { type: Schema.Types.Mixed, default: null },
    error: { type: String, default: "" },
    /** How many businesses it went through, and the ones it failed for (the first 50). */
    businesses: { type: Number, default: 0 },
    failures: {
      type: [{ _id: false, businessId: { type: String }, error: { type: String } }],
      default: [],
    },
    /** It stopped short of its time limit and carries on (a follow-up run, or the next that day). */
    more: { type: Boolean, default: false },
    /** Which follow-up this is: 0 for the scheduled run itself. */
    hop: { type: Number, default: 0 },
  },
  { minimize: false },
);
schema.index({ job: 1, startedAt: -1 });
schema.index({ startedAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

export type JobRun = InferSchemaType<typeof schema> & { _id: Types.ObjectId };
export const JobRunModel = (models.JobRun as Model<JobRun>) ?? model("JobRun", schema);

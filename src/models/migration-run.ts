import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

export const MIGRATION_STATUSES = ["running", "done", "failed"] as const;

/**
 * One data migration, run once per database: which one (its id), whether it's running, finished or
 * failed, what it changed, and when. Inserting the row claims the migration, so two deploys running
 * at the same moment never both run it. The platform's own bookkeeping: no business owns it.
 */
const schema = new Schema(
  {
    _id: { type: String, required: true },
    description: { type: String, default: "" },
    status: { type: String, enum: MIGRATION_STATUSES, required: true },
    startedAt: { type: Date, required: true },
    finishedAt: { type: Date, default: null },
    /** What it changed: counts per collection, records made. */
    result: { type: Schema.Types.Mixed, default: null },
    error: { type: String, default: "" },
  },
  { minimize: false, versionKey: false },
);

export type MigrationRun = InferSchemaType<typeof schema>;
export const MigrationRunModel =
  (models.MigrationRun as Model<MigrationRun>) ?? model("MigrationRun", schema, "migrations");

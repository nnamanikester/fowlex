import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

import { type BusinessBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";

export const EXPORT_STATUSES = ["queued", "running", "done", "failed"] as const;
export type ExportStatus = (typeof EXPORT_STATUSES)[number];

/**
 * A business's "Export everything" too big to build while the owner waits (src/lib/exports): built
 * in the background, kept privately (`storeKey`), and emailed to whoever asked as a link that works
 * until `expiresAt`. MongoDB drops the record a while after that. The business's own: deleted with
 * its data; not in its audit log (the export is logged as an event).
 */
const schema = new Schema({
  /** The membership that asked: the link opens only for them, signed in. */
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  email: { type: String, required: true },
  name: { type: String, default: "" },
  status: { type: String, enum: EXPORT_STATUSES, default: "queued" },
  /** Where the zip is kept (Vercel Blob, or memory in development and tests). */
  storeKey: { type: String, default: null },
  bytes: { type: Number, default: 0 },
  startedAt: { type: Date, default: null },
  doneAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null },
  error: { type: String, default: "" },
});
schema.plugin(basePlugin, { level: "business", audit: false });
schema.index({ businessId: 1, createdAt: -1 });
schema.index({ status: 1, createdAt: 1 });
// Gone a week after its link stops working.
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });

export type ExportJob = InferSchemaType<typeof schema> & BusinessBase & { _id: Types.ObjectId };
export const ExportJobModel =
  (models.ExportJob as Model<ExportJob, object, SoftDeleteMethods>) ?? model("ExportJob", schema);

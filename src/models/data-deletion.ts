import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

export const DELETION_STATUSES = ["scheduled", "paused", "due", "stopped", "done"] as const;
export type DeletionStatus = (typeof DELETION_STATUSES)[number];
/** A deletion still on its way: one at a time per business. */
export const OPEN_DELETIONS: DeletionStatus[] = ["scheduled", "paused", "due"];

/**
 * A business's data queued for deletion (src/lib/billing/retention.ts): it has read only for
 * PlatformSettings.retentionDays, so its data is scheduled to go on `scheduledFor`. On that day it
 * is `due`, and waits for staff to confirm it (data.delete); it never runs by itself. Staff can
 * stop it (data.delete) or pause it (business.suspend); paying stops it.
 *
 * Fowlex's own record, outside the wall between businesses: it outlives the data it deletes, as
 * the record that it was deleted. Every change to it is in the admin audit log.
 */
const schema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, ref: "Business", required: true },
    /** The business's name then, so the record reads after the business is gone. */
    businessName: { type: String, default: "" },
    status: { type: String, enum: DELETION_STATUSES, default: "scheduled" },
    /** Still on its way (scheduled, paused or due): kept with the status, for the one-open rule. */
    open: { type: Boolean, default: true },
    /** When it started reading only (cancelled at its period's end, or unpaid). */
    readOnlySince: { type: Date, required: true },
    scheduledFor: { type: Date, required: true },
    noticeSentAt: { type: Date, default: null },
    pausedAt: { type: Date, default: null },
    stoppedAt: { type: Date, default: null },
    /** Why it was stopped or paused (staff's reason, or "Paid"). */
    note: { type: String, default: "" },
    confirmedAt: { type: Date, default: null },
    confirmedBy: { type: Schema.Types.ObjectId, ref: "PlatformUser", default: null },
    doneAt: { type: Date, default: null },
    /** Records deleted, by collection. */
    deleted: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
);
schema.index({ businessId: 1 }, { unique: true, partialFilterExpression: { open: true }, name: "one_open_deletion" });
schema.index({ status: 1, scheduledFor: 1 });

export type DataDeletion = InferSchemaType<typeof schema>;

export const DataDeletionModel = (models.DataDeletion as Model<DataDeletion>) ?? model("DataDeletion", schema);

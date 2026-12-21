import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

import { businessPlugin } from "./plugins/business";
import { ORIGINS } from "@/lib/audit/context";

/**
 * One change to one record: who (or what: a customer, Paystack, a scheduled job, Fowlex), what
 * (create, update, delete, restore, or an event such as a sign-in), which record, and the before
 * and after values of each field that changed. Append-only: never edited, never deleted, so it has
 * no soft delete of its own.
 *
 * `opId` ties together every row one request or job wrote, so it reads as the one thing someone
 * did. `refs` keeps the records it belongs to (its batch, item, invoice), taken when it was
 * written, so it can always be found again, even once deleted.
 */
const schema = new Schema(
  {
    /** The farm it happened on; null for a change to the business itself. */
    farmId: { type: Schema.Types.ObjectId, ref: "Farm", default: null },
    actorId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    actorName: { type: String, default: "System" },
    origin: { type: String, enum: [...ORIGINS, null], default: null },
    opId: { type: String, default: null },
    action: { type: String, enum: ["create", "update", "delete", "restore", "event"], required: true },
    /** For an event: what happened ("signed_in", "sign_in_locked"). */
    event: { type: String, default: null },
    model: { type: String, required: true },
    docId: { type: Schema.Types.ObjectId, required: true },
    label: { type: String, default: "" },
    refs: { type: Schema.Types.Mixed, default: () => ({}) },
    changes: [
      {
        _id: false,
        field: { type: String, required: true },
        before: { type: Schema.Types.Mixed, default: null },
        after: { type: Schema.Types.Mixed, default: null },
      },
    ],
  },
  { timestamps: { createdAt: true, updatedAt: false }, minimize: false },
);
// businessId: the business it belongs to (filled in from the farm when the writer only knows that).
schema.plugin(businessPlugin);
schema.index({ farmId: 1, createdAt: -1 });
// The activity log of the farm in view and the business's own entries (farmId null): by business, so
// "no farm" never reads other businesses' entries.
schema.index({ businessId: 1, createdAt: -1 });
schema.index({ farmId: 1, model: 1, docId: 1 });
schema.index({ farmId: 1, opId: 1 });
// The console's audit trace: what one console request (its `opId`) changed, in any business.
schema.index({ opId: 1 });

export type AuditLog = InferSchemaType<typeof schema> & {
  _id: Types.ObjectId;
  businessId: Types.ObjectId | null;
  createdAt: Date;
};
export type AuditChange = { field: string; before: unknown; after: unknown };
/** The records a row belongs to, by field: `{ batchId: "…", itemId: "…", sourceKind: "purchase" }`. */
export type AuditRefs = Record<string, string>;

export const AuditLogModel = (models.AuditLog as Model<AuditLog>) ?? model("AuditLog", schema);

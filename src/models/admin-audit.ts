import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

/**
 * One thing a member of Fowlex's staff did in the console (or tried to: a failed sign-in): who,
 * what, to which business and record, the values before and after, the reason they gave, and
 * where from. The platform's own record (no business owns it), and append-only: nothing ever
 * edits or deletes a row.
 */
const schema = new Schema(
  {
    /** The staff member; null when nobody is known (a sign-in with an unknown email). */
    adminId: { type: Schema.Types.ObjectId, ref: "PlatformUser", default: null },
    adminName: { type: String, default: "" },
    adminEmail: { type: String, default: "" },
    /** A permission (`plans.edit`) or a sign-in event (`sign_in`, `sign_in_failed`, …). */
    action: { type: String, required: true },
    /** Which kind of that action, when it matters (`price` for a plan's price). */
    kind: { type: String, default: null },
    target: {
      businessId: { type: Schema.Types.ObjectId, ref: "Business", default: null },
      type: { type: String, default: null },
      id: { type: String, default: null },
    },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    reason: { type: String, default: "" },
    ip: { type: String, default: null },
    userAgent: { type: String, default: null },
    /**
     * The console request that wrote it: every row one action wrote shares it, and so do the
     * business's own activity-log rows it changed (their `opId`). Null on rows from before.
     */
    requestId: { type: String, default: null },
    at: { type: Date, required: true, default: () => new Date() },
  },
  { minimize: false, versionKey: false },
);
schema.index({ at: -1 });
schema.index({ adminId: 1, at: -1 });
schema.index({ action: 1, at: -1 });
schema.index({ "target.businessId": 1, at: -1 });
schema.index({ "target.type": 1, "target.id": 1, at: -1 });
schema.index({ requestId: 1 });

// Append-only: a row is never changed or removed once written.
const CHANGES = [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "findOneAndReplace",
  "replaceOne",
  "findOneAndDelete",
  "deleteOne",
  "deleteMany",
] as const;
for (const op of CHANGES)
  schema.pre(op, function () {
    throw new Error("The admin audit log can't be changed.");
  });
schema.pre("save", function () {
  if (!this.isNew) throw new Error("The admin audit log can't be changed.");
});

export type AdminAudit = InferSchemaType<typeof schema>;
export const AdminAuditModel = (models.AdminAudit as Model<AdminAudit>) ?? model("AdminAudit", schema);

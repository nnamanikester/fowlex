import { type HydratedDocument, type Query, Schema, type Types } from "mongoose";

import { type AuditOptions, auditPlugin } from "./audit";
import { businessPlugin } from "./business";

/** The fields every Fowlex document carries. */
export type Base = {
  /** The business that owns it; filled in from its farm (see businessPlugin). */
  businessId: Types.ObjectId | null;
  farmId: Types.ObjectId;
  createdBy: Types.ObjectId | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type SoftDeleteMethods = {
  /** Marks the document deleted. It stays in the database (and the audit trail) but leaves every query. */
  softDelete(): Promise<void>;
  restore(): Promise<void>;
};

/** Query option: `Model.find().setOptions({ withDeleted: true })` includes soft-deleted documents. */
export const WITH_DELETED = { withDeleted: true } as const;

const QUERIES = [
  "find",
  "findOne",
  "findOneAndUpdate",
  "findOneAndReplace",
  "findOneAndDelete",
  "countDocuments",
  "updateOne",
  "updateMany",
  "replaceOne",
  "deleteOne",
  "deleteMany",
  "distinct",
] as const;

/**
 * Adds what every document needs: `businessId` and `farmId` (each business's data stays its own;
 * `farm: false` for the Farm and Business models themselves), `createdBy`, timestamps, soft delete
 * and the audit log. Deleted documents are
 * left out of every query and aggregation unless it asks for them with WITH_DELETED, so a deleted
 * expense can't leak into a report. `audit: false` only for records that are themselves secrets.
 */
export function basePlugin(
  schema: Schema,
  {
    farm = true,
    uniquePerFarm = false,
    audit = {},
  }: {
    farm?: boolean;
    /** One document per farm (Settings): the farmId index is unique. */
    uniquePerFarm?: boolean;
    audit?: AuditOptions | false;
  } = {},
) {
  if (farm) {
    schema.add({
      farmId: {
        type: Schema.Types.ObjectId,
        ref: "Farm",
        required: true,
        index: uniquePerFarm ? { unique: true } : true,
      },
    });
    businessPlugin(schema);
  }
  schema.add({
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    deletedAt: { type: Date, default: null, index: true },
  });
  schema.set("timestamps", true);

  function hideDeleted(this: Query<unknown, unknown>) {
    if (this.getOptions().withDeleted) return;
    if ("deletedAt" in this.getFilter()) return; // The query says what it wants.
    this.where({ deletedAt: null });
  }
  for (const op of QUERIES) schema.pre(op, hideDeleted);
  // After hideDeleted, so the audit reads the same documents the write will touch.
  if (audit) auditPlugin(schema, audit);

  schema.pre("aggregate", function () {
    if (this.options.withDeleted) return;
    this.pipeline().unshift({ $match: { deletedAt: null } });
  });

  schema.method("softDelete", async function (this: HydratedDocument<Base>) {
    this.deletedAt = new Date();
    await this.save();
  });
  schema.method("restore", async function (this: HydratedDocument<Base>) {
    this.deletedAt = null;
    await this.save();
  });
}

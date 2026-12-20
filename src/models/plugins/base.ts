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
 * Where a record lives: on one `farm` (a house, a batch, its logs and stock), with the whole
 * `business` (a customer, an invoice, the staff, the settings), or `either` (an expense or asset is
 * one farm's or shared by them all, farmId null). `none` is for Farm and Business themselves.
 */
export type Level = "farm" | "business" | "either" | "none";

/** What a business-level record carries instead of a farm. */
export type BusinessBase = Omit<Base, "farmId">;
/** What a record that may belong to one farm or the whole business carries. */
export type EitherBase = Omit<Base, "farmId"> & { farmId: Types.ObjectId | null };

/**
 * Adds what every document needs: `businessId` (each business's data stays its own) and, by its
 * level, `farmId`; `createdBy`, timestamps, soft delete and the audit log. Deleted documents are
 * left out of every query and aggregation unless it asks for them with WITH_DELETED, so a deleted
 * expense can't leak into a report. `audit: false` only for records that are themselves secrets.
 */
/** A schema's level, as basePlugin was told (kept in its options, which a model's copy keeps too). */
export const levelOf = (schema: Schema): Level | undefined => (schema.options as { fowlexLevel?: Level }).fowlexLevel;

export function basePlugin(
  schema: Schema,
  {
    level = "farm",
    unique = false,
    audit = {},
  }: {
    level?: Level;
    /** One document per farm or business (Settings): its owner's index is unique. */
    unique?: boolean;
    audit?: AuditOptions | false;
  } = {},
) {
  (schema.options as { fowlexLevel?: Level }).fowlexLevel = level;
  if (level === "farm" || level === "either")
    schema.add({
      farmId: {
        type: Schema.Types.ObjectId,
        ref: "Farm",
        required: level === "farm",
        default: level === "either" ? null : undefined,
        index: unique && level === "farm" ? { unique: true } : true,
      },
    });
  if (level !== "none") businessPlugin(schema, { unique: unique && level === "business" });
  // A business-level record has no farm: a filter naming one (or any field it doesn't have) is a
  // mistake that would quietly match nothing, so it's refused instead.
  if (level === "business") schema.set("strictQuery", "throw");
  schema.add({
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    // Never indexed alone: every query is narrowed by its business or farm first (src/models/indexes.test.ts).
    deletedAt: { type: Date, default: null },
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

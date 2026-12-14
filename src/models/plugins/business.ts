import {
  type Aggregate,
  type HydratedDocument,
  type PipelineStage,
  type Query,
  Schema,
  Types,
  type UpdateQuery,
} from "mongoose";

import { NO_FARM } from "@/lib/farms/view";
import { currentBusiness, isPlatform, TenantError } from "@/lib/tenancy/context";
import { businessExists, businessOfFarm, toObjectId } from "@/lib/tenancy/farm-business";

type Q = Query<unknown, unknown>;
type Tenant = { businessId?: unknown; farmId?: unknown };

const UPDATES = ["findOneAndUpdate", "updateOne", "updateMany"] as const;
const REPLACES = ["replaceOne", "findOneAndReplace"] as const;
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
 * Adds `businessId`, the business that owns the record (every farm, house, batch and invoice
 * belongs to one), and keeps every record inside its business (tenantGuard).
 *
 * The code that writes a record rarely names its business: it's filled in from the record's farm,
 * or from the business the request works for, on create, insertMany and upsert. A farm of another
 * business is refused. Once set, it never changes: a record can't move to another business.
 */
export function businessPlugin(schema: Schema, { unique = false }: { unique?: boolean } = {}) {
  const ownFarm = schema.pathType("farmId") === "real";
  schema.add({
    businessId: {
      type: Schema.Types.ObjectId,
      ref: "Business",
      required: true,
      // A record with no farm is found by its business: one per business, for Settings.
      index: ownFarm ? false : unique ? { unique: true } : true,
      // Set once (by the record's creation, or the migration for older records), then fixed.
      immutable: (doc: Tenant) => doc.businessId != null,
    },
  });

  // create(), save() and insertMany() all validate each document first.
  schema.pre("validate", async function (this: HydratedDocument<Tenant>) {
    // Someone with no farm works on NO_FARM: nothing is ever written there.
    if (this.farmId != null && String(this.farmId) === NO_FARM)
      throw new TenantError(`A ${modelOf(this)} can't be written without a farm.`);
    const working = currentBusiness();
    const ofFarm = this.farmId == null ? null : await businessOfFarm(this.farmId, this.$session());
    const given = this.businessId ?? null;
    for (const other of [ofFarm, given])
      if (working && other && String(other) !== working)
        throw new TenantError(`A ${modelOf(this)} can't be written into another business.`);
    if (ofFarm && given && String(ofFarm) !== String(given))
      throw new TenantError(`A ${modelOf(this)}'s farm belongs to another business.`);
    if (given == null) this.businessId = ofFarm ?? (working ? new Types.ObjectId(working) : null);
    // Named outright, outside a business: it has to be a real one.
    if (!ofFarm && !working && this.businessId != null && !(await businessExists(this.businessId, this.$session())))
      throw new TenantError(`A ${modelOf(this)} names a business that doesn't exist.`);
  });

  for (const op of UPDATES)
    schema.pre(op, async function (this: Q) {
      const update = withoutBusinessChange((this.getUpdate() ?? {}) as UpdateQuery<Tenant>);
      this.setUpdate(update);
      // An upsert that makes a record from its filter ({ farmId, key }) gets the farm's business.
      const filter = this.getFilter() as Tenant;
      if (!this.getOptions().upsert) return;
      const named = filter.businessId ?? update.$setOnInsert?.businessId;
      if (named != null) {
        if (!currentBusiness() && !(await businessExists(named, this.getOptions().session)))
          throw new TenantError(`${this.model.modelName}.${op} names a business that doesn't exist.`);
        return;
      }
      const businessId = await businessOfFarm(filter.farmId, this.getOptions().session);
      if (businessId) this.setUpdate({ ...update, $setOnInsert: { ...update.$setOnInsert, businessId } });
    });
  // A replacement keeps the business: it only matches a record of the same business, and takes the
  // farm's business when it doesn't name one.
  for (const op of REPLACES)
    schema.pre(op, async function (this: Q) {
      const doc = this.getUpdate() as Tenant | null;
      if (!doc) return;
      const businessId =
        doc.businessId ??
        (await businessOfFarm(doc.farmId ?? (this.getFilter() as Tenant).farmId, this.getOptions().session));
      if (!businessId) return;
      this.setUpdate({ ...doc, businessId });
      this.where({ businessId });
    });

  tenantGuard(schema);
}

/**
 * The wall between businesses, in the data layer: every read, update, delete, count and
 * aggregation on these records stays inside one business.
 *
 * - Inside a business (a signed-in request, a job's turn for one business, a public page that
 *   knows whose link it is), every query is narrowed to that business, so a record of another
 *   business is simply not found; a query that names another business is refused outright.
 * - Outside one (a page render, a script), a query must pin whose records it wants to exact ids:
 *   the business, one of its farms, or the records themselves (`_id`, a unique `reference`), or the
 *   record they belong to (`expenseId`, `source.id`: a follow-up of a record already found). A query that pins none
 *   (a scan by name, status or date, or `farmId: { $ne: … }`) is refused.
 * - `ALL_BUSINESSES` (a lookup that finds the business, like a pay link's token) and `asPlatform`
 *   (the admin console) are the deliberate ways past it.
 *
 * `key` is the field that holds the business (`_id` on Business itself).
 */
export function tenantGuard(schema: Schema, { key = "businessId" }: { key?: "businessId" | "_id" } = {}) {
  // Any id field pins records: the business, a farm, the record, or the record it belongs to.
  const names = (filter: Record<string, unknown>) =>
    Object.entries(filter).some(
      ([field, value]) =>
        (ID_FIELD.test(field) && pinsIds(value)) || (UNIQUE_KEYS.has(field) && typeof value === "string" && !!value),
    );

  for (const op of QUERIES)
    schema.pre(op, function (this: Q) {
      if (this.getOptions().allBusinesses || isPlatform()) return;
      const filter = this.getFilter() as Record<string, unknown>;
      const working = currentBusiness();
      const what = `${this.model.modelName}.${op}`;
      if (working) {
        if (filter[key] != null && !onlyThis(filter[key], working))
          throw new TenantError(`${what} asked for another business's records.`);
        this.where({ [key]: new Types.ObjectId(working) });
        return;
      }
      if (!names(filter))
        throw new TenantError(`${what} doesn't say whose records it wants (it filters on ${fieldsOf(filter)}).`);
    });

  schema.pre("aggregate", function (this: Aggregate<unknown>) {
    if (this.options.allBusinesses || isPlatform()) return;
    const working = currentBusiness();
    const what = `${(this.model() as { modelName: string }).modelName}.aggregate`;
    if (working) {
      this.pipeline().unshift({ $match: { [key]: new Types.ObjectId(working) } });
      return;
    }
    // The pipeline's opening $match stages must name the business (or a farm).
    if (!leadingMatches(this.pipeline()).some(names))
      throw new TenantError(`${what} doesn't say whose records it wants.`);
  });
}

/** A field that holds a record's id: `_id`, `lines._id`, `businessId`, `farmId`, `expenseId`, `source.id`. */
const ID_FIELD = /(^|\.)_id$|Id$|\.id$/;
/** Keys Fowlex makes unique to one record (a payout's Paystack reference): as good as its id. */
const UNIQUE_KEYS = new Set(["reference"]);

/** Whether a filter value is exact ids: one id, `{ $eq: id }` or `{ $in: [ids] }` (not $ne, $exists…). */
function pinsIds(value: unknown): boolean {
  if (toObjectId(value)) return true;
  if (!value || typeof value !== "object") return false;
  const { $eq, $in, ...rest } = value as { $eq?: unknown; $in?: unknown };
  if (Object.keys(rest).length || ($eq === undefined && $in === undefined)) return false;
  if ($eq !== undefined && !toObjectId($eq)) return false;
  return $in === undefined || (Array.isArray($in) && $in.every((v) => toObjectId(v)));
}

/** Whether a filter's value for the business is this business and nothing else. */
function onlyThis(value: unknown, businessId: string): boolean {
  const id = toObjectId(value);
  if (id) return String(id) === businessId;
  if (value && typeof value === "object") {
    const { $eq, $in, ...rest } = value as { $eq?: unknown; $in?: unknown[] };
    if (Object.keys(rest).length) return false;
    if ($eq !== undefined && !onlyThis($eq, businessId)) return false;
    if ($in !== undefined && !(Array.isArray($in) && $in.every((v) => onlyThis(v, businessId)))) return false;
    return $eq !== undefined || $in !== undefined;
  }
  return false;
}

function leadingMatches(pipeline: PipelineStage[]) {
  const matches: Record<string, unknown>[] = [];
  for (const stage of pipeline) {
    if (!("$match" in stage)) break;
    matches.push(stage.$match as Record<string, unknown>);
  }
  return matches;
}

/** The fields a filter names, for an error: never their values. */
const fieldsOf = (filter: Record<string, unknown>) => Object.keys(filter).join(", ") || "nothing";

const modelOf = (doc: HydratedDocument<Tenant>) => (doc.constructor as { modelName?: string }).modelName ?? "record";

/**
 * An update can't change a record's business. One that names it is an upsert's (only used when it
 * makes the record), so it moves to $setOnInsert; on an existing record it's dropped, the way
 * Mongoose drops changes to any immutable field.
 */
function withoutBusinessChange(update: UpdateQuery<Tenant>): UpdateQuery<Tenant> {
  const { businessId: top, ...rest } = update;
  const { businessId: set, ...$set } = (update.$set ?? {}) as Tenant;
  const given = update.$setOnInsert?.businessId ?? set ?? top;
  if (top === undefined && set === undefined) return update;
  return {
    ...rest,
    ...(update.$set ? { $set } : {}),
    ...(given != null ? { $setOnInsert: { ...update.$setOnInsert, businessId: given } } : {}),
  };
}

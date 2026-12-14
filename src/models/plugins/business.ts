import { type HydratedDocument, type Query, Schema, type UpdateQuery } from "mongoose";

import { businessOfFarm } from "@/lib/tenancy/farm-business";

type Q = Query<unknown, unknown>;
type Tenant = { businessId?: unknown; farmId?: unknown };

const UPDATES = ["findOneAndUpdate", "updateOne", "updateMany"] as const;
const REPLACES = ["replaceOne", "findOneAndReplace"] as const;

/**
 * Adds `businessId`, the business that owns the record (every farm, house, batch and invoice
 * belongs to one), and fills it in from the record's farm when the code that writes it only knows
 * the farm: on create, insertMany and upsert. Once set it never changes: a record can't move to
 * another business.
 *
 * It isn't required yet: records written before businesses existed get theirs from the
 * `businesses` migration, and records for a farm that has no business yet stay without one.
 */
export function businessPlugin(schema: Schema) {
  schema.add({
    businessId: {
      type: Schema.Types.ObjectId,
      ref: "Business",
      default: null,
      // Set once (by the record's creation, or the migration for older records), then fixed.
      immutable: (doc: Tenant) => doc.businessId != null,
    },
  });

  // create(), save() and insertMany() all validate each document first.
  schema.pre("validate", async function (this: HydratedDocument<Tenant>) {
    if (this.businessId != null || this.farmId == null) return;
    const businessId = await businessOfFarm(this.farmId, this.$session());
    if (businessId) this.businessId = businessId;
  });

  for (const op of UPDATES)
    schema.pre(op, async function (this: Q) {
      const update = withoutBusinessChange((this.getUpdate() ?? {}) as UpdateQuery<Tenant>);
      this.setUpdate(update);
      // An upsert that makes a record from its filter ({ farmId, key }) gets the farm's business.
      const filter = this.getFilter() as Tenant;
      if (!this.getOptions().upsert || filter.businessId != null || update.$setOnInsert?.businessId != null) return;
      const businessId = await businessOfFarm(filter.farmId, this.getOptions().session);
      if (businessId) this.setUpdate({ ...update, $setOnInsert: { ...update.$setOnInsert, businessId } });
    });
  // A replacement keeps the business: it only matches a record of the same business (or one from
  // before businesses), and takes the farm's business when it doesn't name one.
  for (const op of REPLACES)
    schema.pre(op, async function (this: Q) {
      const doc = this.getUpdate() as Tenant | null;
      if (!doc) return;
      const businessId =
        doc.businessId ??
        (await businessOfFarm(doc.farmId ?? (this.getFilter() as Tenant).farmId, this.getOptions().session));
      if (!businessId) return;
      this.setUpdate({ ...doc, businessId });
      this.where({ businessId: { $in: [businessId, null] } });
    });
}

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

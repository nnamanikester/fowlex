import { type HydratedDocument, type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type BusinessBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";

export const DEAL_KINDS = ["fixed", "percent"] as const;
export const DEAL_APPLIES = ["monthly", "yearly", "both"] as const;

/**
 * A price Fowlex agreed with one business: a fixed price for the interval (`value` in kobo), or a
 * percentage off (`value` in whole percent), for monthly payments, yearly ones or both. It counts
 * from `startsAt` to `endsAt` (null: until changed), and stops early when `endedAt` is set (staff
 * ended it, or a new deal replaced it). One open deal per business at a time.
 *
 * Every price is worked out with it by priceOf() (src/lib/billing/price.ts). The owner sees it,
 * and its end, on the billing page, and is emailed a week before it ends (`endNoticeSentAt`).
 */
const schema = new Schema({
  kind: { type: String, enum: DEAL_KINDS, required: true },
  value: {
    type: Number,
    required: true,
    min: 0,
    validate: { validator: Number.isInteger, message: "A deal's value is a whole number." },
  },
  applies: { type: String, enum: DEAL_APPLIES, default: "both" },
  startsAt: { type: Date, required: true },
  /** When it stops counting; null lasts until it's changed. */
  endsAt: { type: Date, default: null },
  reason: { type: String, required: true, trim: true, maxlength: 500 },
  /** Who on Fowlex's staff agreed it, and their name then; null and "Fowlex" for a migration's. */
  by: { type: Schema.Types.ObjectId, ref: "PlatformUser", default: null },
  byName: { type: String, default: "" },
  /** Ended early, by staff or by a new deal; null while open. */
  endedAt: { type: Date, default: null },
  /** When the owner was told it ends soon. */
  endNoticeSentAt: { type: Date, default: null },
});
schema.plugin(basePlugin, { level: "business", audit: { label: (d) => `${String(d.kind)} deal` } });
// One open deal per business.
schema.index(
  { businessId: 1, endedAt: 1 },
  { unique: true, partialFilterExpression: { endedAt: null, deletedAt: null }, name: "one_open_deal" },
);
// The daily notice of deals ending.
schema.index({ endsAt: 1, endNoticeSentAt: 1 });

export type Deal = InferSchemaType<typeof schema> & BusinessBase;
export type DealDocument = HydratedDocument<Deal, SoftDeleteMethods>;

export const DealModel = (models.Deal as Model<Deal, object, SoftDeleteMethods>) ?? model("Deal", schema);

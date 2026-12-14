import { type HydratedDocument, type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type BusinessBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";
import { FEATURE_KEYS, LIMIT_KEYS } from "@/lib/plans/features";

/**
 * A change Fowlex's staff made to what one business may use, on top of its plan: a feature
 * switched on or off (`kind: "feature"`, `on`), or a limit set (`kind: "limit"`, `value`, null for
 * unlimited). It lasts until `endsAt`, or until changed when that's null.
 *
 * One per business and key: setting it again replaces it, and removing it deletes it (softly).
 * Every change is in the admin audit log with its reason, and in the business's own trail.
 */
const schema = new Schema({
  kind: { type: String, enum: ["feature", "limit"], required: true },
  key: { type: String, enum: [...FEATURE_KEYS, ...LIMIT_KEYS], required: true },
  /** A feature: on or off. */
  on: { type: Boolean, default: null },
  /** A limit: the number allowed, or null for unlimited. */
  value: { type: Number, default: null, min: 0 },
  reason: { type: String, required: true, trim: true, maxlength: 500 },
  /** Who on Fowlex's staff set it, and their name then. */
  by: { type: Schema.Types.ObjectId, ref: "PlatformUser", default: null },
  byName: { type: String, default: "" },
  /** When it stops applying; null lasts until it's changed. */
  endsAt: { type: Date, default: null },
});
schema.plugin(basePlugin, { level: "business", audit: { label: (o) => `${String(o.key)} override` } });
// One live override per business and key.
schema.index(
  { businessId: 1, key: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null }, name: "one_override_per_key" },
);

export type FeatureOverride = InferSchemaType<typeof schema> & BusinessBase;
export type FeatureOverrideDocument = HydratedDocument<FeatureOverride, SoftDeleteMethods>;

export const FeatureOverrideModel =
  (models.FeatureOverride as Model<FeatureOverride, object, SoftDeleteMethods>) ?? model("FeatureOverride", schema);

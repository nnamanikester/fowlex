import { type HydratedDocument, type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { FEATURE_KEYS } from "@/lib/plans/features";

const whole = { validator: Number.isInteger, message: "{PATH} must be whole kobo." };
const count = {
  type: Number,
  default: null,
  min: 0,
  validate: { validator: (v: number | null) => v == null || Number.isInteger(v) },
};

/**
 * One version of a plan businesses subscribe to: what it costs, how many farms it covers, its
 * limits and the features it includes (by key, from src/lib/plans/features.ts).
 *
 * Plans are Fowlex's own, not a business's, so they sit outside the wall between businesses, like
 * Fowlex's staff. Each plan (`key`, "starter") has versions: a business points to the version it
 * signed up on (Business.planId), so raising a price makes a new version for new businesses and
 * leaves everyone on the old one where they are (src/lib/plans/service.ts). `current` marks the
 * version new businesses get. Versions are never deleted.
 *
 * Money is in kobo. A null limit, or `farmsIncluded`, is unlimited; a null `extraFarmKobo` means
 * the plan can't add farms beyond those included.
 */
const schema = new Schema(
  {
    key: { type: String, required: true, lowercase: true, trim: true, match: /^[a-z][a-z0-9_-]*$/, maxlength: 40 },
    version: { type: Number, required: true, min: 1 },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, trim: true, default: "", maxlength: 300 },
    monthlyKobo: { type: Number, required: true, min: 0, validate: whole },
    yearlyKobo: { type: Number, required: true, min: 0, validate: whole },
    farmsIncluded: { ...count, min: 1 },
    extraFarmKobo: {
      type: Number,
      default: null,
      min: 0,
      validate: { validator: (v: number | null) => v == null || Number.isInteger(v) },
    },
    limits: {
      farms: count,
      team: count,
      houses: count,
      active_batches: count,
    },
    features: { type: [{ type: String, enum: FEATURE_KEYS }], default: [] },
    trial: {
      on: { type: Boolean, default: false },
      days: { type: Number, default: 0, min: 0, max: 365 },
      cardNeeded: { type: Boolean, default: false },
    },
    /** Offered on the sign-up and pricing pages; a hidden plan is given by Fowlex (Enterprise). */
    public: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
    /** The plan a new business gets when nobody chooses one. One current version at most. */
    isDefault: { type: Boolean, default: false },
    /** The version new businesses get. Exactly one version of each plan. */
    current: { type: Boolean, default: true },
    /**
     * Retired (src/lib/plans/catalog.ts): offered to nobody new, hidden, never the default; the
     * businesses on it stay until moved. Null while it's in use.
     */
    archivedAt: { type: Date, default: null },
    /** The member of Fowlex's staff who made this version; null when seeded. */
    createdBy: { type: Schema.Types.ObjectId, ref: "PlatformUser", default: null },
  },
  { timestamps: true },
);
schema.index({ key: 1, version: 1 }, { unique: true });
// One current version of each plan.
schema.index({ key: 1 }, { unique: true, partialFilterExpression: { current: true }, name: "one_current_version" });
schema.index({ current: 1, sortOrder: 1 });

export type Plan = InferSchemaType<typeof schema>;
export type PlanDocument = HydratedDocument<Plan>;

export const PlanModel = (models.Plan as Model<Plan>) ?? model("Plan", schema);

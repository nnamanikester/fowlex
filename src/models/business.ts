import { type HydratedDocument, type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type Base, basePlugin, type SoftDeleteMethods } from "./plugins/base";
import { tenantGuard } from "./plugins/business";
import { COUNTRY_CODES, CURRENCY_CODES, DEFAULT_COUNTRY, TIMEZONES } from "@/lib/regions";

export const BUSINESS_STATUSES = ["active", "suspended", "closed"] as const;
export type BusinessStatus = (typeof BUSINESS_STATUSES)[number];

/**
 * A business: the customer that signs up and pays for Fowlex. It owns its farms (each farm its
 * houses), and everything those farms do; every other record carries its `businessId`.
 *
 * Its country fixes its currency, timezone and locale (see lib/regions), so money and dates are
 * never assumed to be naira in Lagos. How it shows itself to its customers (name on invoices, logo,
 * bank details) is in its Settings.
 */
const schema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  /** Its short, unique name in links (`green-acres`); see uniqueSlug(). */
  slug: { type: String, required: true, lowercase: true, trim: true, match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/ },
  status: { type: String, enum: BUSINESS_STATUSES, default: "active" },
  /**
   * Why and when Fowlex suspended it (src/lib/admin/suspension.ts), while `status` is suspended;
   * null otherwise. Older businesses simply don't have it: nothing to move.
   */
  suspension: {
    type: new Schema(
      {
        at: { type: Date, required: true },
        byName: { type: String, default: "" },
        reason: { type: String, default: "" },
      },
      { _id: false },
    ),
    default: null,
  },
  countryCode: { type: String, enum: COUNTRY_CODES, default: DEFAULT_COUNTRY, required: true, immutable: true },
  /** Every amount it records is in this currency, in minor units (kobo for NGN). */
  currency: { type: String, enum: CURRENCY_CODES, required: true, immutable: true },
  timezone: { type: String, enum: TIMEZONES, required: true },
  locale: { type: String, required: true },
  /**
   * The version of a plan it's on (src/models/plan.ts): what it pays and may use. Null until it's
   * given one; until then it's treated as on the default plan.
   */
  planId: { type: Schema.Types.ObjectId, ref: "Plan", default: null, index: true },
  /**
   * The plan version it moves to at its next renewal, when Fowlex changed its plan and chose "at
   * renewal" (src/lib/plans/admin.ts). Billing (phase 4) applies it when the business renews.
   */
  pendingPlanId: { type: Schema.Types.ObjectId, ref: "Plan", default: null },
  /**
   * When its owner finished setting it up (src/lib/onboarding). Null while a business that signed
   * up is still being set up: its owners are sent to /setup until then. Every other business (made
   * by Fowlex, a script, a test, or before sign-up; the setup migration) is set up already.
   */
  setupDoneAt: { type: Date },
  /**
   * Its health, for the console's Businesses list to filter and count in the database
   * (src/lib/admin/businesses.ts refreshHealth): what can't be read cheaply from another record
   * at query time. Its subscription's status, its plan and its owners are read live; these are
   * worked out from its payments and its people's activity, when a payment settles or fails and
   * again every day (the billing job). Null until first worked out.
   */
  health: {
    type: new Schema(
      {
        /** Its latest subscription charge that settled: paid, failed, or none yet. */
        lastCharge: { type: String, enum: ["paid", "failed", null], default: null },
        /** Its people did less than half as much in the last 14 days as in the 14 before. */
        useFalling: { type: Boolean, default: false },
        /** When it was worked out. */
        at: { type: Date, required: true },
      },
      { _id: false },
    ),
    default: null,
  },
});
schema.plugin(basePlugin, { level: "none", audit: { label: (b) => String(b.name) } });
// A business sees only itself; finding one by its slug or for the admin is a deliberate act.
schema.plugin(tenantGuard, { key: "_id" });
schema.index({ slug: 1 }, { unique: true });
schema.index({ status: 1, createdAt: -1 });
// The console's Businesses list: by name, in each view (src/lib/admin/businesses.ts).
schema.index({ name: 1 });
schema.index({ createdAt: 1 });
schema.index({ status: 1, name: 1 });
schema.index({ "health.lastCharge": 1, name: 1 });
schema.index({ "health.useFalling": 1, name: 1 });

export type Business = InferSchemaType<typeof schema> & Omit<Base, "farmId" | "businessId">;
export type BusinessDocument = HydratedDocument<Business, SoftDeleteMethods>;

// Reuse the compiled model across hot reloads.
export const BusinessModel =
  (models.Business as Model<Business, object, SoftDeleteMethods>) ?? model("Business", schema);

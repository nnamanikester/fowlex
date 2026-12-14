import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

/**
 * Fowlex's own billing settings, one document for the whole platform (`key: "platform"`): whether
 * VAT is charged on subscriptions and at what rate, the company's name, address and tax number on
 * its invoices, and the grace days a business gets to pay before it goes read-only.
 *
 * Like plans, it's Fowlex's, not a business's: outside the wall between businesses, and changed
 * only in the console, where each change is in the admin audit log (src/lib/billing/platform.ts).
 * Read with defaults when it's never been saved.
 */
const schema = new Schema(
  {
    key: { type: String, required: true, default: "platform", enum: ["platform"] },
    vatOn: { type: Boolean, default: true },
    /** In percent: 7.5 is Nigeria's rate. */
    vatRate: { type: Number, default: 7.5, min: 0, max: 100 },
    taxNumber: { type: String, trim: true, default: "", maxlength: 60 },
    companyName: { type: String, trim: true, default: "Fowlex", maxlength: 120 },
    address: { type: String, trim: true, default: "", maxlength: 300 },
    /** Days a business has to pay, after its renewal's retries, before it goes read-only. */
    graceDays: {
      type: Number,
      default: 7,
      min: 0,
      max: 60,
      validate: { validator: Number.isInteger, message: "Grace days are whole days." },
    },
    /**
     * Days a business's data is kept after it starts reading only (cancelled, or unpaid), before its
     * deletion is scheduled: a year, as the privacy policy says (src/lib/billing/retention.ts).
     */
    retentionDays: {
      type: Number,
      default: 365,
      min: 30,
      max: 3650,
      validate: { validator: Number.isInteger, message: "Retention is whole days." },
    },
    updatedBy: { type: Schema.Types.ObjectId, ref: "PlatformUser", default: null },
  },
  { timestamps: true },
);
schema.index({ key: 1 }, { unique: true });

export type PlatformSettings = InferSchemaType<typeof schema>;

export const PlatformSettingsModel =
  (models.PlatformSettings as Model<PlatformSettings>) ?? model("PlatformSettings", schema);

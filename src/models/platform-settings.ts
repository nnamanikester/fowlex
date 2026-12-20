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
     * When a refused renewal is tried again: days after the first failure's Lagos day, in order
     * (src/lib/billing/dunning.ts). Null keeps the defaults (1, 3 and 5).
     */
    retryDays: { type: [Number], default: undefined },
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
    /**
     * A notice across the app while Fowlex works on something (src/lib/operations/service.ts):
     * what it says, until when (null: until taken down), and who put it up. Null when there's none.
     */
    maintenance: {
      type: new Schema(
        {
          message: { type: String, required: true, trim: true, maxlength: 300 },
          until: { type: Date, default: null },
          byName: { type: String, default: "" },
          at: { type: Date, required: true },
        },
        { _id: false },
      ),
      default: null,
    },
    /**
     * What's charged on money, per country and currency (src/lib/money/schedule.ts): Paystack's fees
     * where Fowlex set its own (else the country's published ones, src/lib/money/countries.ts), and
     * Fowlex's own charge per plan key (none for a plan not listed). Minor units and basis points.
     */
    feeSchedules: {
      type: [
        new Schema(
          {
            countryCode: { type: String, required: true },
            currency: { type: String, required: true },
            payment: {
              percentBps: { type: Number, min: 0, max: 10_000 },
              flatMinor: { type: Number, min: 0 },
              flatFromMinor: { type: Number, min: 0 },
              capMinor: { type: Number, min: 0, default: null },
            },
            /**
             * Who pays Paystack's fee on money in: the customer, on top (Paystack's "pass charges
             * to customer" preference), or the business. Must match the Paystack Dashboard.
             */
            feePaidBy: { type: String, enum: ["customer", "business"], default: "customer" },
            transfer: {
              type: [{ _id: false, upToMinor: { type: Number, default: null }, feeMinor: Number }],
              default: [],
            },
            fowlex: {
              type: [
                {
                  _id: false,
                  planKey: { type: String, required: true },
                  payment: { percentBps: { type: Number, min: 0, max: 10_000 }, flatMinor: { type: Number, min: 0 } },
                  payout: { percentBps: { type: Number, min: 0, max: 10_000 }, flatMinor: { type: Number, min: 0 } },
                },
              ],
              default: [],
            },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    /**
     * What a business may withdraw, per country and currency (src/lib/wallets/withdrawals.ts): at
     * least, at most at once and in a day, the amount above which Fowlex reviews it, and how many in
     * an hour before the rest pause for review. Unset fields take the country's defaults
     * (src/lib/money/countries.ts). Changed on the console's Withdrawals page, audited.
     */
    withdrawalRules: {
      type: [
        new Schema(
          {
            countryCode: { type: String, required: true },
            currency: { type: String, required: true },
            minMinor: { type: Number, min: 0 },
            maxPerWithdrawalMinor: { type: Number, min: 0 },
            maxPerDayMinor: { type: Number, min: 0 },
            reviewAboveMinor: { type: Number, min: 0 },
            maxPerHour: { type: Number, min: 1 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    /** Every business's withdrawals stopped by Fowlex's staff (withdrawals.freeze), and why; null when not. */
    withdrawalsFrozen: {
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
    /**
     * Where businesses reach Fowlex from the app's Help menu: a WhatsApp number (digits, with the
     * country code) and an email. Empty hides that way. Set on the console's Settings page.
     */
    supportWhatsapp: { type: String, trim: true, default: "", maxlength: 20 },
    supportEmail: { type: String, trim: true, lowercase: true, default: "", maxlength: 200 },
    /**
     * How soon Fowlex answers a message, in hours on the clock (src/lib/help/sla.ts), by its
     * priority: the first reply, and each reply after the person writes again. Null keeps the
     * defaults (SLA_DEFAULTS). Set on the console's Settings page.
     */
    supportSla: {
      type: new Schema({ urgent: Number, high: Number, normal: Number, low: Number }, { _id: false }),
      default: null,
    },
    /**
     * Fowlex-wide switches (src/lib/plans/switches.ts): a feature key → `{ on }`, above every
     * plan. A key that's missing is on. Changed in the console's Settings → Features, audited.
     */
    featureSwitches: {
      type: Map,
      of: new Schema({ on: { type: Boolean, required: true } }, { _id: false }),
      default: undefined,
    },
    updatedBy: { type: Schema.Types.ObjectId, ref: "PlatformUser", default: null },
  },
  { timestamps: true },
);
schema.index({ key: 1 }, { unique: true });

export type PlatformSettings = InferSchemaType<typeof schema>;

export const PlatformSettingsModel =
  (models.PlatformSettings as Model<PlatformSettings>) ?? model("PlatformSettings", schema);

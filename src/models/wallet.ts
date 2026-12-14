import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

import { tenantGuard } from "./plugins/business";

export const WALLET_OWNERS = ["business", "platform"] as const;
export type WalletOwner = (typeof WALLET_OWNERS)[number];
export const WALLET_STATUSES = ["active", "suspended", "disabled"] as const;
export type WalletStatus = (typeof WALLET_STATUSES)[number];
/** Paystack's live or test keys (the simulator counts as test): each has its own wallets, never mixed. */
export const WALLET_MODES = ["live", "test"] as const;
export type WalletMode = (typeof WALLET_MODES)[number];

const minor = {
  type: Number,
  default: 0,
  validate: { validator: Number.isSafeInteger, message: "{PATH} must be whole minor units." },
};

/**
 * Money held for someone, in one currency, in one country, in one Paystack mode.
 *
 * - A business wallet (`ownerType: "business"`, its `businessId`) is what Fowlex owes the business:
 *   money its customers paid in, less what it took out.
 * - The platform wallet (`ownerType: "platform"`, no `businessId`) mirrors Fowlex's own Paystack
 *   balance in that country and currency. Fowlex's own money is the platform wallet less every
 *   business wallet (src/lib/wallets/platform.ts): it can be negative, and is shown as it is.
 *
 * `balance` and `held` are minor units (kobo). `available` = balance − held: what can be spent now;
 * `held` is set aside for money on its way out (a withdrawal Paystack hasn't finished). They change
 * only through the ledger (src/lib/wallets/ledger.ts): a guarded `$inc` in the same transaction as
 * the WalletTransaction that explains it, `version` going up with each.
 *
 * The wall between businesses holds here too (tenantGuard): inside a business, only its own wallet
 * is found; outside one, a query must pin ids. The platform wallet belongs to no business, so it's
 * only reached on purpose: `asPlatform`, or `ALL_BUSINESSES` with its exact owner, country,
 * currency and mode (src/lib/wallets/service.ts `platformWallet`).
 *
 * Not in the audit log (the ledger is the record of every change) and never deleted, with its
 * business or otherwise.
 */
const schema = new Schema(
  {
    ownerType: { type: String, enum: WALLET_OWNERS, required: true, immutable: true },
    businessId: {
      type: Schema.Types.ObjectId,
      ref: "Business",
      default: null,
      immutable: true,
      validate: {
        validator(this: { ownerType?: string }, v: Types.ObjectId | null) {
          return this.ownerType === "platform" ? v == null : v != null;
        },
        message: "A business wallet names its business; the platform wallet names none.",
      },
    },
    countryCode: { type: String, required: true, immutable: true },
    currency: { type: String, required: true, immutable: true },
    mode: { type: String, enum: WALLET_MODES, required: true, immutable: true },
    balance: minor,
    held: { ...minor, min: 0 },
    status: { type: String, enum: WALLET_STATUSES, default: "active" },
    /** Goes up by one with every change to the balance or what's held. */
    version: { type: Number, default: 0 },
  },
  { timestamps: true },
);
schema.plugin(tenantGuard);
schema.index({ ownerType: 1, businessId: 1, currency: 1, countryCode: 1, mode: 1 }, { unique: true });

export type Wallet = InferSchemaType<typeof schema>;
export type WalletDoc = Wallet & { _id: Types.ObjectId };

// Reuse the compiled model across hot reloads.
export const WalletModel = (models.Wallet as Model<Wallet>) ?? model("Wallet", schema);

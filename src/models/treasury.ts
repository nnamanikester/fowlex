import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

import { WALLET_MODES } from "./wallet";

/**
 * Fowlex's own Paystack account, one document per wallet mode (live, or test: test keys and the
 * simulator), kept by the console's Treasury page (src/lib/wallets/treasury.ts):
 *
 * - `opening`: when the wallets were opened ("Open the wallets", once per mode): Paystack's live
 *   balance then, what the platform wallet and every business wallet held just before, and the
 *   business whose Paystack book that money was (the farm that kept the Balance page before
 *   wallets), with the opening it got.
 * - how far Paystack's balance ledger has been read for funding (`readUpTo`), the balance Paystack
 *   last said and when;
 * - the top-up account the Paystack Dashboard shows, for funding the balance;
 * - the last reconcile of Paystack's ledger against the platform wallet, and staff's links.
 *
 * Fowlex's, not a business's: outside the wall between businesses, changed only from the console
 * (audited there).
 */
const schema = new Schema(
  {
    mode: { type: String, enum: WALLET_MODES, required: true, immutable: true },
    opening: {
      type: new Schema(
        {
          at: { type: Date, required: true },
          byName: { type: String, default: "" },
          paystackKobo: { type: Number, required: true },
          platformBeforeKobo: { type: Number, required: true },
          heldBeforeKobo: { type: Number, required: true },
          businessId: { type: Schema.Types.ObjectId, ref: "Business", default: null },
          businessKobo: { type: Number, default: 0 },
        },
        { _id: false },
      ),
      default: null,
    },
    readUpTo: { type: Date, default: null },
    /**
     * Fowlex's own company bank account, the only place its own withdrawal goes (treasury.withdraw,
     * checked with the bank, a Paystack recipient); nothing is withdrawn for 48 hours after it changes.
     */
    companyBank: {
      type: new Schema(
        {
          bankCode: { type: String, required: true },
          bankName: { type: String, default: "" },
          accountNumber: { type: String, required: true },
          accountName: { type: String, required: true },
          recipientCode: { type: String, required: true },
          verifiedAt: { type: Date, required: true },
          setByName: { type: String, default: "" },
        },
        { _id: false },
      ),
      default: null,
    },
    companyBankChangedAt: { type: Date, default: null },
    /** How far reconciling has read Paystack's ledger (src/lib/wallets/reconcile.ts). */
    reconciledUpTo: { type: Date, default: null },
    /**
     * The last reconcile: Paystack's balance and the platform wallet's, and every difference between
     * Paystack's ledger and the platform wallet's lines, key by key (shown on Treasury as an alert).
     */
    reconcile: { type: Schema.Types.Mixed, default: null },
    /** Paystack rows staff linked to a line Fowlex booked under another key (wallet.correct, audited). */
    links: {
      type: [
        new Schema(
          {
            paystackKey: { type: String, required: true },
            toKey: { type: String, required: true },
            byName: { type: String, default: "" },
            at: { type: Date, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    syncedAt: { type: Date, default: null },
    paystackKobo: { type: Number, default: null },
    funding: {
      type: new Schema(
        {
          bankName: { type: String, required: true },
          accountNumber: { type: String, required: true },
          accountName: { type: String, required: true },
        },
        { _id: false },
      ),
      default: null,
    },
  },
  { timestamps: true },
);
schema.index({ mode: 1 }, { unique: true });

export type Treasury = InferSchemaType<typeof schema>;
export type TreasuryDoc = Treasury & { _id: Types.ObjectId };

// Reuse the compiled model across hot reloads.
export const TreasuryModel = (models.Treasury as Model<Treasury>) ?? model("Treasury", schema);

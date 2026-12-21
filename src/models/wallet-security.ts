import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

import { type BusinessBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";

/**
 * How a business's wallet is guarded (src/lib/wallets/security.ts), one per business:
 *
 * - `bank`: the one account money can be withdrawn to, checked with the bank (its name is the
 *   bank's) and with a Paystack transfer recipient. Adding or changing it takes an owner's password
 *   and a two-step code, emails every owner, and starts a 48-hour wait (`bankChangedAt`) before
 *   any withdrawal.
 * - `financeMayWithdraw`: finance may withdraw too (owners always may).
 * - `approvalAboveKobo`: a withdrawal above it waits for a second owner (null: never).
 * - `frozen`: Fowlex's staff stopped withdrawals for this business (withdrawals.freeze), and why.
 */
const schema = new Schema({
  bank: {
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
  bankChangedAt: { type: Date, default: null },
  financeMayWithdraw: { type: Boolean, default: false },
  approvalAboveKobo: { type: Number, default: null, min: 0 },
  frozen: {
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
});
schema.plugin(basePlugin, { level: "business", unique: true, audit: { label: () => "Wallet security" } });
// The console's frozen businesses, the latest first: only the frozen ones are in it.
schema.index({ "frozen.at": -1 }, { partialFilterExpression: { "frozen.at": { $exists: true } } });

export type WalletSecurity = InferSchemaType<typeof schema> & BusinessBase;
export type WalletSecurityDoc = WalletSecurity & { _id: Types.ObjectId };

export const WalletSecurityModel =
  (models.WalletSecurity as Model<WalletSecurity, object, SoftDeleteMethods>) ?? model("WalletSecurity", schema);

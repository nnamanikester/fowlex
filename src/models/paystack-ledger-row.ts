import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

import { WALLET_MODES } from "./wallet";

/**
 * A row of Fowlex's Paystack balance ledger, as reconciling read it (src/lib/wallets/reconcile.ts),
 * kept so each daily run reads only what's new: Paystack's id, when, how much it moved the balance,
 * why, the record behind it (`model`, `modelRow`) and the key it matches the platform wallet by
 * (`key`: the reference of its transaction, transfer or refund, `ledger:<id>` for funding, else
 * `row:<id>`, which nothing Fowlex booked can match).
 *
 * Fowlex's own (no business): outside the wall between businesses, never edited by people; how a
 * difference was settled is in the admin audit log.
 */
const schema = new Schema(
  {
    mode: { type: String, enum: WALLET_MODES, required: true },
    rowId: { type: String, required: true },
    at: { type: Date, required: true },
    differenceKobo: { type: Number, required: true },
    balanceKobo: { type: Number, default: null },
    reason: { type: String, default: "" },
    model: { type: String, default: "" },
    modelRow: { type: String, default: null },
    key: { type: String, required: true },
  },
  { timestamps: true },
);
schema.index({ mode: 1, rowId: 1 }, { unique: true });
schema.index({ mode: 1, key: 1 });

export type PaystackLedgerRow = InferSchemaType<typeof schema>;
export type PaystackLedgerRowDoc = PaystackLedgerRow & { _id: Types.ObjectId };

export const PaystackLedgerRowModel =
  (models.PaystackLedgerRow as Model<PaystackLedgerRow>) ?? model("PaystackLedgerRow", schema);

import {
  type HydratedDocument,
  type InferSchemaType,
  model,
  type Model,
  models,
  type Query,
  Schema,
  type Types,
} from "mongoose";

import { tenantGuard } from "./plugins/business";
import { WALLET_MODES, WALLET_OWNERS } from "./wallet";

export const TX_DIRECTIONS = ["credit", "debit"] as const;
export type TxDirection = (typeof TX_DIRECTIONS)[number];

/**
 * What a movement is, for people and reports:
 * - deposit: money paid into Paystack for the wallet (a customer's payment by transfer, a top-up);
 * - payment: a customer's payment for an invoice or sale;
 * - payout: money sent from the wallet to a supplier or staff member;
 * - withdrawal: the owner taking money out to their own bank;
 * - fee: Paystack's charge (on a payment or a transfer);
 * - charge: Fowlex's own charge;
 * - funding: Fowlex putting money in: into its Paystack balance (the platform wallet), or into a
 *   business's wallet from its own money (wallet.fund, src/lib/wallets/funding.ts);
 * - reversal: undoing an earlier movement (reversalOf names it);
 * - adjustment: a correction by Fowlex's staff (wallet.correct), or an opening balance;
 * - subscription: a business paying Fowlex for its plan.
 */
export const TX_CATEGORIES = [
  "deposit",
  "payment",
  "payout",
  "withdrawal",
  "fee",
  "charge",
  "funding",
  "reversal",
  "adjustment",
  "subscription",
] as const;
export type TxCategory = (typeof TX_CATEGORIES)[number];

/**
 * processing: set aside (held), not yet gone. The rest are final; only a success can be reversed.
 * imported: history from before wallets (the farm's Paystack balance book, migration
 * 2026-12-26-balance-history), kept with its original date for the record; it never moves a
 * balance (the opening balance took that money in whole) and never changes.
 */
export const TX_STATUSES = ["processing", "success", "failed", "cancelled", "reversed", "imported"] as const;
export type TxStatus = (typeof TX_STATUSES)[number];

export const ACTOR_TYPES = ["user", "platform_user", "system"] as const;

const minor = (min: number) => ({
  type: Number,
  required: true,
  min,
  immutable: true,
  validate: { validator: Number.isSafeInteger, message: "{PATH} must be whole minor units." },
});

/**
 * One line of a wallet's ledger: what moved its balance, by how much, and why. Append-only.
 *
 * Money: `amount` is the movement's principal and `charge` the charges on it, in minor units. A
 * credit adds `amount − charge` (a ₦50,000 payment with ₦850 of fees adds ₦49,150); a debit takes
 * `amount + charge` (a ₦10,000 withdrawal with a ₦25 fee takes ₦10,025). `balanceBefore` and
 * `balanceAfter` are the wallet's balance either side of it (set when a held debit settles).
 *
 * `reference` is unique per wallet: the same movement can never be booked twice on one wallet,
 * and each leg of a posting is on its own wallet under the posting's reference.
 *
 * Nothing about the money ever changes once written, and nothing is ever deleted (the hooks below
 * refuse it). What may change: `status`, once, from processing to final (with the balances and
 * `settledAt` then known) or from success to reversed (with `reversedBy`); Paystack's ids, once
 * known; and `failure`. A mistake is put right by a reversal or an adjustment, never an edit.
 */
const schema = new Schema(
  {
    walletId: { type: Schema.Types.ObjectId, ref: "Wallet", required: true, immutable: true },
    ownerType: { type: String, enum: WALLET_OWNERS, required: true, immutable: true },
    /** The wallet's business; null on the platform wallet's lines. */
    businessId: { type: Schema.Types.ObjectId, ref: "Business", default: null, immutable: true },
    countryCode: { type: String, required: true, immutable: true },
    currency: { type: String, required: true, immutable: true },
    mode: { type: String, enum: WALLET_MODES, required: true, immutable: true },
    direction: { type: String, enum: TX_DIRECTIONS, required: true, immutable: true },
    amount: minor(1),
    charge: { ...minor(0), required: false, default: 0 },
    balanceBefore: { type: Number, default: null },
    balanceAfter: { type: Number, default: null },
    category: { type: String, enum: TX_CATEGORIES, required: true, immutable: true },
    /** In plain words, for the wallet page: "Payment for INV-2026-0012 from Bola". */
    purpose: { type: String, default: "", maxlength: 300, immutable: true },
    status: { type: String, enum: TX_STATUSES, required: true },
    reference: { type: String, required: true, immutable: true },
    /** Who or what is on the other side: a customer, a bank account, a business. */
    counterparty: {
      type: new Schema(
        {
          name: { type: String, default: "" },
          bankName: { type: String, default: "" },
          accountNumber: { type: String, default: "" },
          businessId: { type: Schema.Types.ObjectId, ref: "Business", default: null },
        },
        { _id: false },
      ),
      default: null,
      immutable: true,
    },
    /** Who started it: someone at the business, someone on Fowlex's staff, or Fowlex itself. */
    actor: {
      type: new Schema(
        {
          type: { type: String, enum: ACTOR_TYPES, required: true },
          id: { type: Schema.Types.ObjectId, default: null },
          name: { type: String, default: "" },
        },
        { _id: false },
      ),
      default: () => ({ type: "system", id: null, name: "Fowlex" }),
      immutable: true,
    },
    paystack: {
      reference: { type: String, default: null },
      transferCode: { type: String, default: null },
      transferId: { type: String, default: null },
      transactionId: { type: String, default: null },
    },
    /** What the movement was about: invoice, payout, billing payment ids and the like. */
    details: { type: Schema.Types.Mixed, default: null, immutable: true },
    /** The line this one reverses. */
    reversalOf: { type: Schema.Types.ObjectId, ref: "WalletTransaction", default: null, immutable: true },
    /** The line that reversed this one. */
    reversedBy: { type: Schema.Types.ObjectId, ref: "WalletTransaction", default: null },
    settledAt: { type: Date, default: null },
    failure: { type: String, default: "" },
  },
  { timestamps: true },
);
schema.plugin(tenantGuard);
schema.index({ walletId: 1, reference: 1 }, { unique: true });
schema.index({ walletId: 1, createdAt: -1 });
schema.index({ businessId: 1, createdAt: -1 });
schema.index({ reference: 1 });
// The console's failed transfers (and the ledger narrowed by status), newest first.
schema.index({ mode: 1, status: 1, category: 1, createdAt: -1 });

/** The only fields an update may touch (see above). */
export const MUTABLE_TX_FIELDS = new Set([
  "status",
  "balanceBefore",
  "balanceAfter",
  "settledAt",
  "reversedBy",
  "failure",
  "updatedAt",
  "paystack.reference",
  "paystack.transferCode",
  "paystack.transferId",
  "paystack.transactionId",
]);

/** A change the ledger doesn't allow: an edit to money, a delete, a status going backwards. */
export class AppendOnlyError extends Error {
  override name = "AppendOnlyError";
}

/** Every field an update names, `$set`/`$inc`/… and bare fields alike. */
function fieldsOf(update: Record<string, unknown>) {
  const fields: string[] = [];
  for (const [k, v] of Object.entries(update)) {
    if (!k.startsWith("$")) fields.push(k);
    else if (k === "$setOnInsert") continue;
    else if (v && typeof v === "object") fields.push(...Object.keys(v));
  }
  return fields;
}

const ALLOWED_OPS = new Set(["$set"]);

type Q = Query<unknown, unknown>;

for (const op of ["updateOne", "updateMany", "findOneAndUpdate"] as const)
  schema.pre(op, function (this: Q) {
    const update = (this.getUpdate() ?? {}) as Record<string, unknown>;
    const ops = Object.keys(update).filter((k) => k.startsWith("$") && k !== "$setOnInsert");
    if (ops.some((o) => !ALLOWED_OPS.has(o)))
      throw new AppendOnlyError(`A wallet transaction is only ever $set, never ${ops.join(", ")}.`);
    if (this.getOptions().upsert) throw new AppendOnlyError("Wallet transactions are written once, never upserted.");
    const bad = fieldsOf(update).filter((f) => !MUTABLE_TX_FIELDS.has(f));
    if (bad.length) throw new AppendOnlyError(`A wallet transaction's ${bad.join(", ")} never change.`);
    const set = (update.$set ?? {}) as Record<string, unknown>;
    const filter = this.getFilter() as Record<string, unknown>;
    // Status only moves forward: processing → final, or success → reversed (with the line that did it).
    if ("status" in set) {
      const to = set.status;
      const from = filter.status;
      const ok =
        (from === "processing" && ["success", "failed", "cancelled"].includes(String(to))) ||
        (from === "success" && to === "reversed" && set.reversedBy != null);
      if (!ok) throw new AppendOnlyError(`A wallet transaction can't go from ${String(from)} to ${String(to)}.`);
    } else if ("reversedBy" in set) throw new AppendOnlyError("A reversal link comes with the reversed status.");
  });

for (const op of ["replaceOne", "findOneAndReplace", "deleteOne", "deleteMany", "findOneAndDelete"] as const)
  schema.pre(op, function () {
    throw new AppendOnlyError(`Wallet transactions are never ${op.includes("eplace") ? "replaced" : "deleted"}.`);
  });
schema.pre("deleteOne", { document: true, query: false }, function () {
  throw new AppendOnlyError("Wallet transactions are never deleted.");
});
// A loaded line is never saved back: what may change, changes through the ledger's guarded updates.
schema.pre("save", function (this: HydratedDocument<unknown>) {
  if (!this.isNew)
    throw new AppendOnlyError("Wallet transactions change only through the ledger (src/lib/wallets/ledger.ts).");
});

export type WalletTransaction = InferSchemaType<typeof schema>;
export type WalletTransactionDoc = WalletTransaction & { _id: Types.ObjectId; createdAt: Date; updatedAt: Date };

export const WalletTransactionModel =
  (models.WalletTransaction as Model<WalletTransaction>) ?? model("WalletTransaction", schema);

import mongoose, { type Types } from "mongoose";

import type { Migration } from "./runner";

/**
 * The farm's Paystack balance book (BalanceEntry, kept before wallets by the business that ran the
 * Balance page) becomes the platform wallet's history: each entry is copied to the platform
 * wallet's ledger (NG/NGN, in its mode: live, or test for test keys and the simulator) with its
 * original date, marked `imported`. An imported line never moves a balance (replay and every total
 * count only success, reversed and processing lines), so nothing is counted twice: the money it
 * describes is taken in whole by the opening balance, booked from Paystack's live balance by the
 * console's one-time "Open the wallets" (src/lib/wallets/treasury.ts), which a migration can't do
 * (it can't rely on calling Paystack at build time).
 *
 * Collections and fields are named as they are today. Safe to run again: each entry is written once
 * (`import:balance:<entry id>`, unique per wallet), and the platform wallet is opened at ₦0 only
 * when it isn't there.
 */

const CATEGORY: Record<string, string> = {
  opening: "adjustment",
  funding: "funding",
  transfer: "payout",
  transfer_fee: "fee",
  transfer_reversal: "reversal",
  collection: "payment",
  collection_fee: "fee",
  refund: "reversal",
  service_charge: "fee",
  other: "adjustment",
};

type Entry = {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  mode: string;
  direction: "credit" | "debit";
  category: string;
  amountKobo: number;
  balanceAfterKobo?: number | null;
  occurredAt: Date;
  description?: string;
  channel?: string;
  counterparty?: { name?: string; bankName?: string; accountNumber?: string } | null;
  expenseId?: Types.ObjectId | null;
  payoutId?: Types.ObjectId | null;
  paystack?: {
    ledgerId?: string | null;
    reference?: string | null;
    transferCode?: string | null;
    transferId?: string | null;
  } | null;
};

export const balanceHistoryMigration: Migration = {
  id: "2026-12-26-balance-history",
  description: "Copy the farm's Paystack balance book into the platform wallet's ledger as imported history",
  async up({ dryRun, log }) {
    const db = mongoose.connection;
    const entries = db.collection<Entry>("balanceentries");
    const wallets = db.collection("wallets");
    const lines = db.collection("wallettransactions");
    const all = await entries
      .find({ deletedAt: null, amountKobo: { $gt: 0 } })
      .sort({ occurredAt: 1, _id: 1 })
      .toArray();
    const walletIds = new Map<string, Types.ObjectId>();
    let imported = 0;
    let already = 0;
    for (const e of all) {
      const mode = e.mode === "live" ? "live" : "test";
      const reference = `import:balance:${String(e._id)}`;
      if (dryRun) {
        const wallet = await wallets.findOne({
          ownerType: "platform",
          businessId: null,
          countryCode: "NG",
          currency: "NGN",
          mode,
        });
        if (wallet && (await lines.countDocuments({ walletId: wallet._id, reference }))) already++;
        else imported++;
        continue;
      }
      let walletId = walletIds.get(mode);
      if (!walletId) {
        const keys = { ownerType: "platform", businessId: null, countryCode: "NG", currency: "NGN", mode };
        const now = new Date();
        const wallet = await wallets.findOneAndUpdate(
          keys,
          {
            $setOnInsert: {
              ...keys,
              balance: 0,
              held: 0,
              status: "active",
              version: 0,
              createdAt: now,
              updatedAt: now,
            },
          },
          { upsert: true, returnDocument: "after" },
        );
        walletId = wallet!._id as Types.ObjectId;
        walletIds.set(mode, walletId);
      }
      const written = await lines.updateOne(
        { walletId, reference },
        {
          $setOnInsert: {
            walletId,
            ownerType: "platform",
            businessId: null,
            countryCode: "NG",
            currency: "NGN",
            mode,
            direction: e.direction,
            amount: e.amountKobo,
            charge: 0,
            balanceBefore: null,
            balanceAfter: e.balanceAfterKobo ?? null,
            category: CATEGORY[e.category] ?? "adjustment",
            purpose: (e.description || e.category).slice(0, 300),
            status: "imported",
            reference,
            counterparty: e.counterparty
              ? {
                  name: e.counterparty.name ?? "",
                  bankName: e.counterparty.bankName ?? "",
                  accountNumber: e.counterparty.accountNumber ?? "",
                  businessId: null,
                }
              : null,
            actor: { type: "system", id: null, name: "Fowlex" },
            paystack: {
              reference: e.paystack?.reference ?? null,
              transferCode: e.paystack?.transferCode ?? null,
              transferId: e.paystack?.transferId ?? null,
              transactionId: null,
            },
            details: {
              imported: true,
              balanceEntryId: String(e._id),
              fromBusinessId: String(e.businessId),
              bookCategory: e.category,
              bookMode: e.mode,
              channel: e.channel ?? "",
              ledgerId: e.paystack?.ledgerId ?? null,
              expenseId: e.expenseId ? String(e.expenseId) : null,
              payoutId: e.payoutId ? String(e.payoutId) : null,
            },
            reversalOf: null,
            reversedBy: null,
            settledAt: e.occurredAt,
            failure: "",
            createdAt: e.occurredAt,
            updatedAt: e.occurredAt,
          },
        },
        { upsert: true },
      );
      if (written.upsertedCount) imported++;
      else already++;
    }
    log(
      `${dryRun ? "Would import" : "Imported"} ${imported} Paystack book entries as the platform wallet's history (${already} already there)`,
    );
    return { imported, already };
  },
};

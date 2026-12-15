import mongoose from "mongoose";

import type { Migration } from "./runner";

/**
 * Subscription payments made before the wallet ledger began aren't posted to it one by one: the
 * money they brought is already in (or long gone from) Fowlex's Paystack balance, which the platform
 * wallet takes up whole as its opening balance (step 5.13). Posting them now would count it twice.
 * So each one paid before this deploy is marked posted (`postedAt` its payment time), with no
 * ledger line; from here on every new one is posted as it's paid (src/lib/wallets/billing.ts).
 *
 * Collections are named as they are today. Safe to run again: only payments still unposted change.
 */
export const billingBeforeLedgerMigration: Migration = {
  id: "2026-12-25-billing-before-ledger",
  description: "Mark subscription payments made before the wallet ledger as posted (in the opening balance)",
  async up({ dryRun, log }) {
    const payments = mongoose.connection.collection("billingpayments");
    const filter = { kind: "subscription", status: "success", amountKobo: { $gt: 0 }, postedAt: null };
    const count = await payments.countDocuments(filter);
    if (!dryRun && count)
      await payments.updateMany(filter, [{ $set: { postedAt: { $ifNull: ["$paidAt", "$$NOW"] } } }]);
    log(`${dryRun ? "Would mark" : "Marked"} ${count} earlier subscription payments as in the opening balance`);
    return { marked: count };
  },
};

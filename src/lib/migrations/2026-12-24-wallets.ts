import mongoose, { type Types } from "mongoose";

import type { Migration } from "./runner";
import { walletMode } from "@/lib/wallets/mode";

type Business = { _id: Types.ObjectId; countryCode?: string; currency?: string };

/**
 * A wallet at ₦0 for every business there is, in its own country and currency, and Fowlex's
 * platform wallet for each country and currency they're in: all in this deploy's Paystack mode
 * (live with live keys, else test). Opening balances are set later, on purpose (Fowlex Farms' in
 * step 5.13), never guessed here.
 *
 * Collections are named as they are today. Safe to run again: a wallet already there is left as
 * it is (balance and all), so nothing is ever made twice or reset.
 */
export const walletsMigration: Migration = {
  id: "2026-12-24-wallets",
  description: "Give every business a ₦0 wallet, and Fowlex a platform wallet per country and currency",
  async up({ dryRun, log }) {
    const db = mongoose.connection;
    const wallets = db.collection("wallets");
    const mode = walletMode();
    const businesses = await db
      .collection("businesses")
      .find<Business>({ deletedAt: null }, { projection: { countryCode: 1, currency: 1 } })
      .toArray();
    const fresh = { balance: 0, held: 0, status: "active", version: 0 };
    let made = 0;
    let platforms = 0;
    const regions = new Map<string, { countryCode: string; currency: string }>();
    for (const b of businesses) {
      const countryCode = b.countryCode ?? "NG";
      const currency = b.currency ?? "NGN";
      regions.set(`${countryCode}:${currency}`, { countryCode, currency });
      const keys = { ownerType: "business", businessId: b._id, countryCode, currency, mode };
      if (await wallets.findOne(keys, { projection: { _id: 1 } })) continue;
      made++;
      if (!dryRun) await upsert(keys);
    }
    for (const region of regions.values()) {
      const keys = { ownerType: "platform", businessId: null, ...region, mode };
      if (await wallets.findOne(keys, { projection: { _id: 1 } })) continue;
      platforms++;
      if (!dryRun) await upsert(keys);
    }
    log(
      `${dryRun ? "Would make" : "Made"} ${made} business wallets and ${platforms} platform wallets (${mode}), all at ₦0`,
    );
    return { mode, businessWallets: made, platformWallets: platforms };

    async function upsert(keys: Record<string, unknown>) {
      const now = new Date();
      await wallets.updateOne(
        keys,
        { $setOnInsert: { ...keys, ...fresh, createdAt: now, updatedAt: now } },
        { upsert: true },
      );
    }
  },
};

import { type ClientSession, Types } from "mongoose";

import { walletMode } from "./mode";
import { type MoneyRegion, moneyConfig } from "@/lib/money/countries";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { type WalletDoc, type WalletMode, WalletModel } from "@/models/wallet";

/**
 * Opening wallets: kept free of server-only imports, because createBusiness (and so scripts and
 * data migrations, which run outside the server) opens one. Callers connect first.
 */

export type OpenOptions = { mode?: WalletMode; session?: ClientSession };

const isDuplicate = (error: unknown) => (error as { code?: number })?.code === 11000;

/**
 * Finds the wallet with exactly these keys, making it at ₦0 when it isn't there. Safe to call any
 * number of times at once: the unique index keeps it to one, and a loser of the race reads the
 * winner's. Inside a transaction the race can't be retried here (the transaction is spoiled), so
 * the error goes up and the transaction runs again.
 */
async function openWallet(keys: Record<string, unknown>, session: ClientSession | undefined, past: boolean) {
  const options = past ? ALL_BUSINESSES : {};
  try {
    return (await WalletModel.findOneAndUpdate(
      keys,
      { $setOnInsert: { ...keys, balance: 0, held: 0, status: "active", version: 0 } },
      { upsert: true, returnDocument: "after", session, ...options },
    ).lean<WalletDoc>())!;
  } catch (error) {
    if (!isDuplicate(error) || session) throw error;
    return (await WalletModel.findOne(keys).setOptions(options).lean<WalletDoc>())!;
  }
}

/** A business's wallet in `region` and this mode (or `mode`), made at ₦0 the first time. */
export function openBusinessWallet(businessId: unknown, region: MoneyRegion, { mode, session }: OpenOptions = {}) {
  moneyConfig(region);
  return openWallet(
    {
      ownerType: "business",
      businessId: new Types.ObjectId(String(businessId)),
      countryCode: region.countryCode,
      currency: region.currency,
      mode: mode ?? walletMode(),
    },
    session,
    false,
  );
}

/**
 * Fowlex's platform wallet for `region` in this mode (or `mode`), made at ₦0 the first time. It
 * belongs to no business, so it's reached past the wall on purpose, by its exact keys.
 */
export function openPlatformWallet(region: MoneyRegion, { mode, session }: OpenOptions = {}) {
  moneyConfig(region);
  return openWallet(
    {
      ownerType: "platform",
      businessId: null,
      countryCode: region.countryCode,
      currency: region.currency,
      mode: mode ?? walletMode(),
    },
    session,
    true,
  );
}

import "server-only";

import { openBusinessWallet, type OpenOptions, openPlatformWallet } from "./open";
import { walletMode } from "./mode";
import type { ClientSession } from "mongoose";

import { connectDb } from "@/lib/db";
import type { MoneyRegion } from "@/lib/money/countries";
import { regionOfBusiness } from "@/lib/money/region";
import { asPlatform } from "@/lib/tenancy/context";
import { type WalletDoc, type WalletMode, WalletModel } from "@/models/wallet";

export { walletMode } from "./mode";

/** What can be spent now: the balance less what's set aside for money on its way out. */
export const available = (w: { balance: number; held: number }) => w.balance - w.held;

/**
 * A business's wallet in its own country and currency, in this mode (or `mode`), made at ₦0 the
 * first time (safe to call at once from many places: one wallet). Inside a request for another
 * business, refused by the wall between businesses. `region` saves reading the business.
 */
export async function businessWallet(
  businessId: unknown,
  { region, ...options }: OpenOptions & { region?: MoneyRegion } = {},
): Promise<WalletDoc> {
  await connectDb();
  return openBusinessWallet(businessId, region ?? (await regionOfBusiness(businessId, options.session)), options);
}

/** A business wallet as its screens show it. */
export type WalletSummary = { currency: string; mode: WalletMode; balance: number; held: number; available: number };

/** The business's wallet in figures, for its screens (opened at ₦0 the first time). */
export async function walletSummary(businessId: unknown): Promise<WalletSummary> {
  const w = await businessWallet(businessId);
  return { currency: w.currency, mode: w.mode, balance: w.balance, held: w.held, available: available(w) };
}

/** What a business's wallet(s) in this mode hold, read only (nothing opened): 0 with none yet. */
export async function walletBalanceOf(businessId: unknown, mode: WalletMode = walletMode()) {
  await connectDb();
  const wallets = await WalletModel.find(
    { ownerType: "business", businessId: String(businessId), mode },
    { balance: 1 },
  ).lean<{ balance: number }[]>();
  return wallets.reduce((n, w) => n + w.balance, 0);
}

/**
 * Fowlex's platform wallet for a country and currency, in this mode (or `mode`): the mirror of its
 * Paystack balance there, made at ₦0 the first time.
 */
export async function platformWallet(region: MoneyRegion, options: OpenOptions = {}): Promise<WalletDoc> {
  await connectDb();
  return openPlatformWallet(region, options);
}

/**
 * What every business wallet in a country, currency and mode holds together (balances, and what's
 * held within them). A test-mode wallet never counts in a live total, nor a live one in a test
 * total. Read across businesses on purpose: for Fowlex's position, never for one business.
 */
export async function businessWalletsTotal(
  region: MoneyRegion,
  mode: WalletMode = walletMode(),
  session?: ClientSession,
) {
  await connectDb();
  const [row] = await asPlatform(() =>
    WalletModel.aggregate<{ balance: number; held: number; wallets: number }>([
      { $match: { ownerType: "business", countryCode: region.countryCode, currency: region.currency, mode } },
      { $group: { _id: null, balance: { $sum: "$balance" }, held: { $sum: "$held" }, wallets: { $sum: 1 } } },
    ]).session(session ?? null),
  );
  return { balance: row?.balance ?? 0, held: row?.held ?? 0, wallets: row?.wallets ?? 0 };
}

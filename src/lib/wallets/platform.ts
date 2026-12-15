import "server-only";

import { businessWalletsTotal, platformWallet, walletMode } from "./service";
import type { MoneyRegion } from "@/lib/money/countries";
import type { WalletMode } from "@/models/wallet";

/** The platform wallet for a country, currency and mode (opened at ₦0 the first time). */
export { platformWallet } from "./service";

/**
 * Fowlex's money in one country, currency and mode, the way the Pickriders wallet counts it:
 *
 * - `platform`: the platform wallet's balance, the mirror of Fowlex's Paystack balance there;
 * - `held`: what every live (or, in test, every test) business wallet holds together: money
 *   Fowlex owes businesses;
 * - `ours` = platform − held: what is Fowlex's own (its subscriptions and charges, less Paystack
 *   fees it didn't pass on). Negative is a loss, and is shown as it is: never floored at zero.
 *
 * `inFlight` is what businesses have set aside for money on its way out (still in both figures
 * until Paystack confirms it).
 */
export type Position = {
  countryCode: string;
  currency: string;
  mode: WalletMode;
  platform: number;
  held: number;
  ours: number;
  inFlight: number;
  businessWallets: number;
};

export async function position(region: MoneyRegion, mode: WalletMode = walletMode()): Promise<Position> {
  const [platform, businesses] = await Promise.all([
    platformWallet(region, { mode }),
    businessWalletsTotal(region, mode),
  ]);
  return {
    countryCode: region.countryCode,
    currency: region.currency,
    mode,
    platform: platform.balance,
    held: businesses.balance,
    ours: platform.balance - businesses.balance,
    inFlight: businesses.held,
    businessWallets: businesses.wallets,
  };
}

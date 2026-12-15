// Safe for the browser: data and arithmetic only.

import { COUNTRIES, type CountryCode, CURRENCIES, type CurrencyCode } from "@/lib/regions";

/**
 * Where money is, for every money function: the country (whose Paystack, banks and rules apply)
 * and the currency (whose minor units the amounts are in). A business's comes from its record
 * (`Business.countryCode` and `currency`, fixed at sign-up); nothing is ever assumed to be naira.
 */
export type MoneyRegion = { countryCode: string; currency: string };

/**
 * Paystack's fee for taking a local payment: `percentBps` (basis points, 150 = 1.5%) of the amount,
 * plus `flatMinor` once the amount is at least `flatFromMinor`, at most `capMinor` (null: no cap).
 */
export type PaymentFeeSchedule = {
  percentBps: number;
  flatMinor: number;
  flatFromMinor: number;
  capMinor: number | null;
};

/** One band of Paystack's transfer fee: `feeMinor` for a transfer up to `upToMinor` (null: any above). */
export type TransferFeeBand = { upToMinor: number | null; feeMinor: number };

/**
 * What a business may take out of its wallet, by default: at least `minMinor`, at most
 * `maxPerWithdrawalMinor` at once and `maxPerDayMinor` in 24 hours; above `reviewAboveMinor`
 * Fowlex reviews it first, and more than `maxPerHour` in an hour pause for review. Fowlex's console
 * may change each per country (src/lib/wallets/withdrawals.ts `withdrawalRules`).
 */
export type WithdrawalLimits = {
  minMinor: number;
  maxPerWithdrawalMinor: number;
  maxPerDayMinor: number;
  reviewAboveMinor: number;
  maxPerHour: number;
};

/** Where the list of banks to pay comes from: Paystack's `/bank?country=` for that country. */
export type BankListSource = { provider: "paystack"; country: string; currency: string };

/** Everything about money in one country and currency. Amounts are in that currency's minor units. */
export type MoneyConfig = {
  countryCode: string;
  currency: string;
  /** Minor units in one major unit: 100 kobo to the naira. */
  minorUnits: number;
  /** Paystack's defaults; Fowlex's console may override them (src/lib/paystack/fees.ts). */
  paymentFee: PaymentFeeSchedule;
  /** In ascending order; the last band has `upToMinor: null`. */
  transferFees: TransferFeeBand[];
  withdrawal: WithdrawalLimits;
  banks: BankListSource;
};

const key = (countryCode: string, currency: string) => `${countryCode}:${currency}`;

/** Nigeria in naira: Paystack's published Nigerian schedule. */
const NIGERIA: MoneyConfig = {
  countryCode: "NG",
  currency: "NGN",
  minorUnits: CURRENCIES.NGN.minorUnits,
  // 1.5%, plus ₦100 from ₦2,500, at most ₦2,000.
  paymentFee: { percentBps: 150, flatMinor: 10_000, flatFromMinor: 250_000, capMinor: 200_000 },
  // ₦10 up to ₦5,000, ₦25 up to ₦50,000, ₦50 above.
  transferFees: [
    { upToMinor: 500_000, feeMinor: 1_000 },
    { upToMinor: 5_000_000, feeMinor: 2_500 },
    { upToMinor: null, feeMinor: 5_000 },
  ],
  // ₦1,000 at least, ₦5,000,000 a time, ₦10,000,000 a day; Fowlex looks first above ₦2,000,000,
  // and at a fourth in an hour.
  withdrawal: {
    minMinor: 100_000,
    maxPerWithdrawalMinor: 500_000_000,
    maxPerDayMinor: 1_000_000_000,
    reviewAboveMinor: 200_000_000,
    maxPerHour: 3,
  },
  banks: { provider: "paystack", country: "nigeria", currency: "NGN" },
};

/**
 * Every country and currency Fowlex moves money in. Adding one is an entry here (and in
 * lib/regions), not a code change: fees, limits and banks are always looked up by both.
 */
const CONFIGS = new Map<string, MoneyConfig>([[key(NIGERIA.countryCode, NIGERIA.currency), NIGERIA]]);

/** A country and currency Fowlex doesn't move money in: never guessed. */
export class UnknownMoneyRegion extends Error {
  override name = "UnknownMoneyRegion";
  constructor(region: MoneyRegion) {
    super(`Fowlex doesn't move money in ${region.currency} in ${region.countryCode}.`);
  }
}

/** The money rules for a country and its currency; throws for a pair Fowlex doesn't know. */
export function moneyConfig(region: MoneyRegion): MoneyConfig {
  const found = CONFIGS.get(key(region.countryCode, region.currency));
  if (!found) throw new UnknownMoneyRegion(region);
  return found;
}

/** Whether Fowlex moves money in this country and currency. */
export const hasMoneyConfig = (region: MoneyRegion) => CONFIGS.has(key(region.countryCode, region.currency));

/** Every country and currency Fowlex moves money in. */
export const moneyConfigs = (): MoneyConfig[] => [...CONFIGS.values()];

/**
 * Adds a country's money rules. For tests (a made-up second country) and the next country's
 * entry; returns a function that takes it away again. Its currency must be one lib/regions knows,
 * or one the test made up on purpose.
 */
export function addMoneyConfig(config: MoneyConfig) {
  const k = key(config.countryCode, config.currency);
  if (CONFIGS.has(k)) throw new Error(`Money rules for ${k} are already there.`);
  validateMoneyConfig(config);
  CONFIGS.set(k, config);
  return () => void CONFIGS.delete(k);
}

/** Throws on rules that can't be right: fractions of a minor unit, bands out of order, no last band. */
export function validateMoneyConfig(config: MoneyConfig) {
  const whole = (n: number | null) => n === null || (Number.isSafeInteger(n) && n >= 0);
  const { paymentFee: p, transferFees: bands, withdrawal: w } = config;
  if (!Number.isSafeInteger(config.minorUnits) || config.minorUnits < 1) throw new Error("Minor units must be whole.");
  if (![p.percentBps, p.flatMinor, p.flatFromMinor, p.capMinor].every(whole))
    throw new Error("Payment fees are whole minor units and basis points.");
  if (!bands.length || bands.at(-1)!.upToMinor !== null) throw new Error("The last transfer band has no upper limit.");
  for (let i = 0; i < bands.length; i++) {
    if (!whole(bands[i].feeMinor) || !whole(bands[i].upToMinor))
      throw new Error("Transfer fees are whole minor units.");
    if (i > 0 && bands[i].upToMinor !== null && bands[i].upToMinor! <= bands[i - 1].upToMinor!)
      throw new Error("Transfer bands go up.");
    if (i < bands.length - 1 && bands[i].upToMinor === null) throw new Error("Only the last transfer band is open.");
  }
  if (
    ![w.minMinor, w.maxPerWithdrawalMinor, w.maxPerDayMinor, w.reviewAboveMinor].every(whole) ||
    w.minMinor > w.maxPerWithdrawalMinor ||
    w.maxPerWithdrawalMinor > w.maxPerDayMinor
  )
    throw new Error("Withdrawal limits are whole minor units: the least, then at once, then in a day.");
  if (!Number.isSafeInteger(w.maxPerHour) || w.maxPerHour < 1) throw new Error("At least one withdrawal an hour.");
}

/** A supported country's own region (its currency from lib/regions). */
export const regionOfCountry = (country: CountryCode): { countryCode: CountryCode; currency: CurrencyCode } => ({
  countryCode: country,
  currency: COUNTRIES[country].currency,
});

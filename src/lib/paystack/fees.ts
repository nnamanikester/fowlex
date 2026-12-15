// Safe for the browser: arithmetic only.

import { type MoneyRegion, moneyConfig, type PaymentFeeSchedule, type TransferFeeBand } from "@/lib/money/countries";

/**
 * Paystack's fee for taking a local payment of `amount` (minor units) in `region`: its country's
 * schedule (src/lib/money/countries.ts), or `schedule` when Fowlex's console has set its own. In
 * Nigeria: 1.5%, plus ₦100 from ₦2,500, at most ₦2,000.
 */
export function paymentFee(amount: number, region: MoneyRegion, schedule?: PaymentFeeSchedule) {
  assertMinor(amount);
  const s = schedule ?? moneyConfig(region).paymentFee;
  if (amount <= 0) return 0;
  const fee = Math.round((amount * s.percentBps) / 10_000) + (amount >= s.flatFromMinor ? s.flatMinor : 0);
  return s.capMinor === null ? fee : Math.min(fee, s.capMinor);
}

/**
 * Paystack's fee for sending `amount` to a bank account in `region`, by its bands. In Nigeria: ₦10
 * up to ₦5,000, ₦25 up to ₦50,000, ₦50 above.
 */
export function transferFee(amount: number, region: MoneyRegion, bands?: TransferFeeBand[]) {
  assertMinor(amount);
  const list = bands ?? moneyConfig(region).transferFees;
  return (list.find((b) => b.upToMinor === null || amount <= b.upToMinor) ?? list.at(-1)!).feeMinor;
}

/**
 * What the customer pays so that `amount` is left once Paystack keeps its fee: the way Paystack's
 * "pass charges to customer" works it out (https://support.paystack.com/en/articles/2130306):
 * `(amount + flat) / (1 − percent)`, rounded up to the minor unit, the flat part only when that
 * comes to its threshold or more (₦2,500 in Nigeria), and `amount + cap` once the fee would pass
 * the cap. Paystack reports the difference as its fee, so the business is left exactly `amount`.
 * Real Nigerian payments match it to the kobo (₦10,000 → ₦10,253.81, ₦80,000 → ₦81,319.80).
 */
export function withFee(amount: number, region: MoneyRegion, schedule?: PaymentFeeSchedule) {
  assertMinor(amount);
  if (amount <= 0) return amount;
  const s = schedule ?? moneyConfig(region).paymentFee;
  const keep = 10_000 - s.percentBps;
  if (keep <= 0) throw new RangeError("Paystack can't keep all of a payment.");
  // Whole numbers throughout: (x × 10,000) ÷ what's kept of each 10,000, rounded up.
  const grossUp = (x: number) => Math.floor((x * 10_000 + keep - 1) / keep);
  let gross = grossUp(amount);
  if (gross >= s.flatFromMinor) gross = grossUp(amount + s.flatMinor);
  if (s.capMinor !== null && gross - amount > s.capMinor) gross = amount + s.capMinor;
  return gross;
}

function assertMinor(amount: number) {
  if (!Number.isSafeInteger(amount)) throw new RangeError(`Money must be whole minor units, got ${amount}`);
}

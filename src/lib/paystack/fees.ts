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
 * What to ask for so that `amount` is left once Paystack takes its fee: the customer pays the
 * charge, the way Paystack's checkout passes it on. The smallest such amount, to the minor unit.
 */
export function withFee(amount: number, region: MoneyRegion, schedule?: PaymentFeeSchedule) {
  if (amount <= 0) return amount;
  const fee = (gross: number) => paymentFee(gross, region, schedule);
  let gross = amount;
  // The fee grows with what's asked: settle on it in a few steps, then step up past any rounding.
  for (let i = 0; i < 10; i++) gross = amount + fee(gross);
  while (gross - fee(gross) < amount) gross += 1;
  while (gross - 1 - fee(gross - 1) >= amount) gross -= 1;
  return gross;
}

function assertMinor(amount: number) {
  if (!Number.isSafeInteger(amount)) throw new RangeError(`Money must be whole minor units, got ${amount}`);
}

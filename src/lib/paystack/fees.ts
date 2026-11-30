// Safe for the browser: arithmetic only.

/** Paystack's fee for taking a local payment, in kobo: 1.5%, plus ₦100 from ₦2,500, at most ₦2,000. */
export const chargeFee = (amount: number) =>
  Math.min(Math.round(amount * 0.015) + (amount >= 250_000 ? 10_000 : 0), 200_000);

/**
 * What to ask for so that `amount` is left once Paystack takes its fee: the customer pays the
 * charge, the way Paystack's checkout passes it on. The smallest such amount, to the kobo.
 */
export function withFee(amount: number) {
  if (amount <= 0) return amount;
  let gross = amount;
  // The fee grows with what's asked: settle on it in a few steps, then step up past any rounding.
  for (let i = 0; i < 10; i++) gross = amount + chargeFee(gross);
  while (gross - chargeFee(gross) < amount) gross += 1;
  while (gross - 1 - chargeFee(gross - 1) >= amount) gross -= 1;
  return gross;
}

// Safe for the browser: arithmetic only.

import { type MoneyRegion, moneyConfig, type PaymentFeeSchedule, type TransferFeeBand } from "./countries";
import { paymentFee, transferFee, withFee } from "@/lib/paystack/fees";

/** Fowlex's own charge on a movement: `percentBps` (basis points: 50 = 0.5%) of it, plus `flatMinor`. */
export type ChargeRate = { percentBps: number; flatMinor: number };
export const NO_CHARGE: ChargeRate = Object.freeze({ percentBps: 0, flatMinor: 0 });

/** Fowlex's charges for businesses on one plan (by the plan's key, every version of it). */
export type PlanCharges = { payment: ChargeRate; payout: ChargeRate };

/**
 * Who pays Paystack's fee on money in. `customer`: the payer pays it on top of the bill (Paystack's
 * "pass charges to customer" preference, which is on for Fowlex's Paystack), and the business gets
 * the bill less only Fowlex's charge. `business`: the payer pays the bill and the business carries
 * Paystack's fee. It must match the preference in the Paystack Dashboard (Settings → Preferences →
 * "Who should pay the transaction fees?"): Paystack's checkout follows that preference on its own.
 */
export const FEE_PAYERS = ["customer", "business"] as const;
export type FeePayer = (typeof FEE_PAYERS)[number];
export const DEFAULT_FEE_PAYER: FeePayer = "customer";

/**
 * Everything that's charged on money in one country and currency: Paystack's fees (its country's
 * published schedule unless Fowlex's console set its own), who pays Paystack's fee on money in, and
 * Fowlex's charge per plan (₦0 for a plan not listed). Saved in PlatformSettings (`feeSchedules`),
 * edited in the console.
 */
export type FeeSchedule = MoneyRegion & {
  payment: PaymentFeeSchedule;
  /** Who pays Paystack's fee on a payment in, as the Paystack Dashboard is set. */
  feePaidBy: FeePayer;
  transfer: TransferFeeBand[];
  fowlex: Record<string, PlanCharges>;
};

/** A country's schedule as Paystack publishes it, the customer paying its fee, with no Fowlex charges. */
export function defaultSchedule(region: MoneyRegion): FeeSchedule {
  const config = moneyConfig(region);
  return {
    countryCode: region.countryCode,
    currency: region.currency,
    payment: { ...config.paymentFee },
    feePaidBy: DEFAULT_FEE_PAYER,
    transfer: config.transferFees.map((b) => ({ ...b })),
    fowlex: {},
  };
}

/** A rate on an amount, to the nearest minor unit (halves up). */
export const rated = (amount: number, rate: ChargeRate) =>
  Math.round((amount * rate.percentBps) / 10_000) + rate.flatMinor;

export type ChargeKind = "payment" | "payout";

export type ChargeLine = { key: "amount" | "paystack" | "fowlex" | "net" | "total"; label: string; amount: number };

/**
 * The one split of a movement's money, shown before it's confirmed, on receipts, and booked by the
 * ledger, so the three always agree.
 *
 * - A payment in (a customer paying the business) of the bill `amount`. When the customer pays
 *   Paystack's fee (`feePaidBy: "customer"`, Fowlex's setting): the customer pays `total` = amount
 *   + Paystack's fee, Paystack keeps its fee, and the business gets `net` = amount − Fowlex's
 *   charge. When the business pays it: the customer pays `total` = amount, and the business gets
 *   `net` = amount − Paystack's fee − Fowlex's charge (never below zero: Fowlex's charge gives way
 *   first).
 * - A payout (the business sending money out of its wallet): `amount` goes to the bank account,
 *   Paystack takes its transfer fee and Fowlex its charge on top: `total` = amount + both leaves
 *   the wallet. The sender always pays a transfer's fee.
 */
export type Charges = {
  kind: ChargeKind;
  currency: string;
  /** A payment: the bill (what pays off the invoice, or tops up the wallet). A payout: what's sent. */
  amount: number;
  paystackFee: number;
  fowlexCharge: number;
  /** Who pays Paystack's fee: on a payment, by the schedule; a payout's sender always does. */
  feePaidBy: FeePayer;
  /** A payment: what the business gets. A payout: the amount itself. */
  net: number;
  /** A payment: what the payer pays (the bill, plus Paystack's fee when they pay it). A payout: what leaves the wallet. */
  total: number;
  lines: ChargeLine[];
};

/** A payment's split from its parts, with its lines. */
function paymentSplit(
  currency: string,
  feePaidBy: FeePayer,
  amount: number,
  paystackFee: number,
  fowlexCharge: number,
): Charges {
  const customer = feePaidBy === "customer";
  const net = customer ? amount - fowlexCharge : amount - paystackFee - fowlexCharge;
  const total = customer ? amount + paystackFee : amount;
  return {
    kind: "payment",
    currency,
    amount,
    paystackFee,
    fowlexCharge,
    feePaidBy,
    net,
    total,
    lines: customer
      ? [
          { key: "amount", label: "Amount", amount },
          { key: "paystack", label: "Paystack's fee, paid by the customer", amount: paystackFee },
          { key: "total", label: "The customer pays", amount: total },
          { key: "fowlex", label: "Fowlex's charge", amount: fowlexCharge },
          { key: "net", label: "To the wallet", amount: net },
        ]
      : [
          { key: "amount", label: "Amount", amount },
          { key: "paystack", label: "Paystack's fee", amount: paystackFee },
          { key: "fowlex", label: "Fowlex's charge", amount: fowlexCharge },
          { key: "net", label: "To the wallet", amount: net },
        ],
  };
}

/**
 * Works out the split of `amount` (minor units) for a business on plan `planKey`, by `schedule`.
 * `feePaidBy` overrides the schedule's (a payment asked for under an earlier setting settles by it).
 */
export function chargesFor({
  kind,
  amount,
  schedule,
  planKey,
  feePaidBy,
}: {
  kind: ChargeKind;
  amount: number;
  schedule: FeeSchedule;
  planKey?: string | null;
  feePaidBy?: FeePayer | null;
}): Charges {
  if (!Number.isSafeInteger(amount) || amount < 0)
    throw new RangeError(`Money must be whole minor units, got ${amount}`);
  const rate = (planKey && schedule.fowlex[planKey]?.[kind]) || NO_CHARGE;
  const currency = schedule.currency;
  if (kind === "payment") {
    if ((feePaidBy ?? schedule.feePaidBy ?? DEFAULT_FEE_PAYER) === "customer") {
      // The customer pays what's asked so that, once Paystack takes its fee, the bill is left.
      const paystackFee = withFee(amount, schedule, schedule.payment) - amount;
      return paymentSplit(currency, "customer", amount, paystackFee, Math.min(rated(amount, rate), amount));
    }
    const paystackFee = Math.min(paymentFee(amount, schedule, schedule.payment), amount);
    const fowlexCharge = Math.min(rated(amount, rate), amount - paystackFee);
    return paymentSplit(currency, "business", amount, paystackFee, fowlexCharge);
  }
  const paystackFee = amount > 0 ? transferFee(amount, schedule, schedule.transfer) : 0;
  const fowlexCharge = amount > 0 ? rated(amount, rate) : 0;
  const total = amount + paystackFee + fowlexCharge;
  return {
    kind,
    currency,
    amount,
    paystackFee,
    fowlexCharge,
    feePaidBy: "business",
    net: amount,
    total,
    lines: [
      { key: "amount", label: "Amount", amount },
      { key: "paystack", label: "Paystack's transfer fee", amount: paystackFee },
      { key: "fowlex", label: "Fowlex's charge", amount: fowlexCharge },
      { key: "total", label: "Total", amount: total },
    ],
  };
}

/**
 * Several movements of one kind and currency as one split (a month's pay: one transfer each, each
 * with its own fee), to show before confirming them together. Each is worked out on its own first.
 */
export function sumCharges(list: Charges[], kind: ChargeKind, currency: string): Charges {
  const sum = (f: (c: Charges) => number) => list.reduce((n, c) => n + f(c), 0);
  if (list.some((c) => c.kind !== kind || c.currency !== currency))
    throw new RangeError("Only charges of one kind and currency add up.");
  const amount = sum((c) => c.amount);
  const paystackFee = sum((c) => c.paystackFee);
  const fowlexCharge = sum((c) => c.fowlexCharge);
  if (kind === "payment") {
    const payers = new Set(list.map((c) => c.feePaidBy));
    if (payers.size > 1) throw new RangeError("Only payments whose fee the same side pays add up.");
    return paymentSplit(currency, list[0]?.feePaidBy ?? DEFAULT_FEE_PAYER, amount, paystackFee, fowlexCharge);
  }
  const total = sum((c) => c.total);
  return {
    kind,
    currency,
    amount,
    paystackFee,
    fowlexCharge,
    feePaidBy: "business",
    net: amount,
    total,
    lines: [
      { key: "amount", label: "Amount", amount },
      { key: "paystack", label: "Paystack's transfer fee", amount: paystackFee },
      { key: "fowlex", label: "Fowlex's charge", amount: fowlexCharge },
      { key: "total", label: "Total", amount: total },
    ],
  };
}

/**
 * The same split with Paystack's real figures in place of the schedule's: once money has moved,
 * Paystack's own fee is what it kept (a payment) or took (a payout). Fowlex's charge stays as
 * worked out. `fowlex: false` leaves Fowlex's charge out (a business topping up its own wallet).
 *
 * A payment also takes `paid`, what the payer really paid (Paystack's verified amount; the split's
 * `total` when not given):
 *
 * - the customer paying the fee, and at least the bill paid: the business's share is the bill as
 *   asked, less Fowlex's charge, whatever Paystack's real fee came to (the difference from the
 *   estimate is Paystack's and Fowlex's, on the platform wallet); anything paid beyond what was
 *   asked (the bill and the estimated fee) is the payer's money too, and the business's;
 * - the customer paying the fee but less than the bill coming in, or the business paying the fee:
 *   the business carries Paystack's real fee on what came in (Fowlex's charge gives way first, so
 *   `net` is never below zero).
 */
export function withPaystackFee(
  charges: Charges,
  paystackFee: number,
  { fowlex = true, paid }: { fowlex?: boolean; paid?: number } = {},
): Charges {
  if (!Number.isSafeInteger(paystackFee) || paystackFee < 0)
    throw new RangeError(`Money must be whole minor units, got ${paystackFee}`);
  const wanted = fowlex ? charges.fowlexCharge : 0;
  if (charges.kind === "payout") {
    const total = charges.amount + paystackFee + wanted;
    const figures: Record<ChargeLine["key"], number> = {
      amount: charges.amount,
      paystack: paystackFee,
      fowlex: wanted,
      net: charges.amount,
      total,
    };
    return {
      ...charges,
      paystackFee,
      fowlexCharge: wanted,
      total,
      lines: charges.lines.map((l) => ({ ...l, amount: figures[l.key] })),
    };
  }
  const came = paid ?? charges.total;
  if (!Number.isSafeInteger(came) || came < 0) throw new RangeError(`Money must be whole minor units, got ${came}`);
  const fee = Math.min(paystackFee, came);
  if (charges.feePaidBy === "customer" && came >= charges.amount) {
    const amount = charges.amount + Math.max(0, came - charges.total);
    const split = paymentSplit(charges.currency, "customer", amount, fee, Math.min(wanted, amount));
    // What was really paid, whatever Paystack's fee came to.
    return { ...split, total: came, lines: split.lines.map((l) => (l.key === "total" ? { ...l, amount: came } : l)) };
  }
  return paymentSplit(charges.currency, "business", came, fee, Math.min(wanted, came - fee));
}

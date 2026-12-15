// Safe for the browser: arithmetic only.

import { type MoneyRegion, moneyConfig, type PaymentFeeSchedule, type TransferFeeBand } from "./countries";
import { paymentFee, transferFee } from "@/lib/paystack/fees";

/** Fowlex's own charge on a movement: `percentBps` (basis points: 50 = 0.5%) of it, plus `flatMinor`. */
export type ChargeRate = { percentBps: number; flatMinor: number };
export const NO_CHARGE: ChargeRate = Object.freeze({ percentBps: 0, flatMinor: 0 });

/** Fowlex's charges for businesses on one plan (by the plan's key, every version of it). */
export type PlanCharges = { payment: ChargeRate; payout: ChargeRate };

/**
 * Everything that's charged on money in one country and currency: Paystack's fees (its country's
 * published schedule unless Fowlex's console set its own) and Fowlex's charge per plan (₦0 for a
 * plan not listed). Saved in PlatformSettings (`feeSchedules`), edited in the console.
 */
export type FeeSchedule = MoneyRegion & {
  payment: PaymentFeeSchedule;
  transfer: TransferFeeBand[];
  fowlex: Record<string, PlanCharges>;
};

/** A country's schedule as Paystack publishes it, with no Fowlex charges. */
export function defaultSchedule(region: MoneyRegion): FeeSchedule {
  const config = moneyConfig(region);
  return {
    countryCode: region.countryCode,
    currency: region.currency,
    payment: { ...config.paymentFee },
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
 * ledger, so the three always agree. Businesses carry the charges:
 *
 * - a payment in (a customer paying the business): `amount` arrives, Paystack keeps `paystackFee`,
 *   Fowlex takes `fowlexCharge`, and `net` = amount − both goes to the business's wallet (never
 *   below zero: Fowlex's charge gives way first);
 * - a payout (the business sending money out of its wallet): `amount` goes to the bank account,
 *   Paystack takes its transfer fee and Fowlex its charge on top: `total` = amount + both leaves
 *   the wallet.
 */
export type Charges = {
  kind: ChargeKind;
  currency: string;
  amount: number;
  paystackFee: number;
  fowlexCharge: number;
  /** A payment: what the business gets. A payout: the amount itself. */
  net: number;
  /** A payout: what leaves the wallet. A payment: the amount itself (what the payer pays). */
  total: number;
  lines: ChargeLine[];
};

/** Works out the split of `amount` (minor units) for a business on plan `planKey`, by `schedule`. */
export function chargesFor({
  kind,
  amount,
  schedule,
  planKey,
}: {
  kind: ChargeKind;
  amount: number;
  schedule: FeeSchedule;
  planKey?: string | null;
}): Charges {
  if (!Number.isSafeInteger(amount) || amount < 0)
    throw new RangeError(`Money must be whole minor units, got ${amount}`);
  const rate = (planKey && schedule.fowlex[planKey]?.[kind]) || NO_CHARGE;
  const currency = schedule.currency;
  if (kind === "payment") {
    const paystackFee = Math.min(paymentFee(amount, schedule, schedule.payment), amount);
    const fowlexCharge = Math.min(rated(amount, rate), amount - paystackFee);
    const net = amount - paystackFee - fowlexCharge;
    return {
      kind,
      currency,
      amount,
      paystackFee,
      fowlexCharge,
      net,
      total: amount,
      lines: [
        { key: "amount", label: "Amount", amount },
        { key: "paystack", label: "Paystack's fee", amount: paystackFee },
        { key: "fowlex", label: "Fowlex's charge", amount: fowlexCharge },
        { key: "net", label: "To the wallet", amount: net },
      ],
    };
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
  const net = sum((c) => c.net);
  const total = sum((c) => c.total);
  const payment = kind === "payment";
  return {
    kind,
    currency,
    amount,
    paystackFee,
    fowlexCharge,
    net,
    total,
    lines: [
      { key: "amount", label: "Amount", amount },
      { key: "paystack", label: payment ? "Paystack's fee" : "Paystack's transfer fee", amount: paystackFee },
      { key: "fowlex", label: "Fowlex's charge", amount: fowlexCharge },
      payment ? { key: "net", label: "To the wallet", amount: net } : { key: "total", label: "Total", amount: total },
    ],
  };
}

/**
 * The same split with Paystack's real fee in place of the schedule's: once money has moved,
 * Paystack's own figure is what it kept (a payment) or took (a payout), and the business carries
 * that. Fowlex's charge stays as worked out (on a payment it still gives way first, so `net` is
 * never below zero). `fowlex: false` leaves Fowlex's charge out (a business topping up its own
 * wallet).
 */
export function withPaystackFee(charges: Charges, paystackFee: number, { fowlex = true } = {}): Charges {
  if (!Number.isSafeInteger(paystackFee) || paystackFee < 0)
    throw new RangeError(`Money must be whole minor units, got ${paystackFee}`);
  const { kind, amount } = charges;
  const payment = kind === "payment";
  const fee = payment ? Math.min(paystackFee, amount) : paystackFee;
  const wanted = fowlex ? charges.fowlexCharge : 0;
  const fowlexCharge = payment ? Math.min(wanted, amount - fee) : wanted;
  const net = payment ? amount - fee - fowlexCharge : amount;
  const total = payment ? amount : amount + fee + fowlexCharge;
  const figures: Record<ChargeLine["key"], number> = { amount, paystack: fee, fowlex: fowlexCharge, net, total };
  return {
    ...charges,
    paystackFee: fee,
    fowlexCharge,
    net,
    total,
    lines: charges.lines.map((l) => ({ ...l, amount: figures[l.key] })),
  };
}

import { describe, expect, it } from "vitest";

import {
  chargesFor,
  defaultSchedule,
  type FeeSchedule,
  NO_CHARGE,
  rated,
  sumCharges,
  withPaystackFee,
} from "./charges";

const NG = { countryCode: "NG", currency: "NGN" };
const N = (naira: number) => naira * 100;
// The business paying Paystack's fee (the setting turned that way); the customer paying it below.
const schedule: FeeSchedule = { ...defaultSchedule(NG), feePaidBy: "business" };
const onTop: FeeSchedule = defaultSchedule(NG);
const growth = { payment: { percentBps: 100, flatMinor: 0 }, payout: NO_CHARGE };
const pay = (amount: number, s: FeeSchedule = schedule, planKey?: string | null) =>
  chargesFor({ kind: "payment", amount, schedule: s, planKey });
const send = (amount: number, s: FeeSchedule = schedule, planKey?: string | null) =>
  chargesFor({ kind: "payout", amount, schedule: s, planKey });

describe("the split of a payment", () => {
  it("takes Paystack's fee at the band edges: 1.5% below ₦2,500, plus ₦100 from it, at most ₦2,000", () => {
    expect(pay(N(2_499)).paystackFee).toBe(3_749);
    expect(pay(N(2_500)).paystackFee).toBe(13_750);
    expect(pay(N(126_666)).paystackFee).toBe(199_999);
    expect(pay(N(126_667)).paystackFee).toBe(N(2_000));
    expect(pay(N(1_000_000)).paystackFee).toBe(N(2_000));
  });

  it("leaves the business ₦49,150 of ₦50,000, with no Fowlex charge by default", () => {
    expect(pay(N(50_000))).toEqual({
      kind: "payment",
      currency: "NGN",
      amount: N(50_000),
      paystackFee: N(850),
      fowlexCharge: 0,
      feePaidBy: "business",
      net: N(49_150),
      total: N(50_000),
      lines: [
        { key: "amount", label: "Amount", amount: N(50_000) },
        { key: "paystack", label: "Paystack's fee", amount: N(850) },
        { key: "fowlex", label: "Fowlex's charge", amount: 0 },
        { key: "net", label: "To the wallet", amount: N(49_150) },
      ],
    });
  });

  it("adds Fowlex's charge for the business's plan, never taking more than is left", () => {
    const s: FeeSchedule = {
      ...schedule,
      fowlex: {
        growth: { payment: { percentBps: 100, flatMinor: N(50) }, payout: NO_CHARGE },
        greedy: { payment: { percentBps: 10_000, flatMinor: 0 }, payout: NO_CHARGE },
      },
    };
    expect(pay(N(50_000), s, "growth")).toMatchObject({ fowlexCharge: N(550), net: N(48_600) });
    expect(pay(N(50_000), s, "starter").fowlexCharge).toBe(0);
    expect(pay(N(50_000), s, null).fowlexCharge).toBe(0);
    expect(pay(N(50_000), s, "greedy")).toMatchObject({ fowlexCharge: N(49_150), net: 0 });
    // A tiny payment never goes below nothing either.
    expect(pay(1)).toMatchObject({ paystackFee: 0, net: 1 });
    expect(pay(0)).toMatchObject({ paystackFee: 0, fowlexCharge: 0, net: 0 });
  });

  it("refuses money that isn't whole minor units", () => {
    expect(() => pay(1.5)).toThrow(RangeError);
    expect(() => send(-1)).toThrow(RangeError);
  });
});

describe("the split of a payment whose customer pays Paystack's fee on top", () => {
  const s: FeeSchedule = { ...onTop, fowlex: { growth } };

  it("is the default: the customer pays the bill and Paystack's fee, the business gets the bill", () => {
    expect(onTop.feePaidBy).toBe("customer");
    // ₦50,000: Paystack's formula asks ₦50,862.95, and keeps ₦862.95.
    expect(pay(N(50_000), onTop)).toEqual({
      kind: "payment",
      currency: "NGN",
      amount: N(50_000),
      paystackFee: 86_295,
      fowlexCharge: 0,
      feePaidBy: "customer",
      net: N(50_000),
      total: 5_086_295,
      lines: [
        { key: "amount", label: "Amount", amount: N(50_000) },
        { key: "paystack", label: "Paystack's fee, paid by the customer", amount: 86_295 },
        { key: "total", label: "The customer pays", amount: 5_086_295 },
        { key: "fowlex", label: "Fowlex's charge", amount: 0 },
        { key: "net", label: "To the wallet", amount: N(50_000) },
      ],
    });
    // Above the cap, it's ₦2,000 on top; nothing is nothing.
    expect(pay(N(1_000_000), onTop)).toMatchObject({ paystackFee: N(2_000), total: N(1_002_000) });
    expect(pay(0, onTop)).toMatchObject({ paystackFee: 0, total: 0, net: 0 });
  });

  it("takes only Fowlex's charge off the bill, never more than the bill", () => {
    expect(pay(N(50_000), s, "growth")).toMatchObject({ fowlexCharge: N(500), net: N(49_500), total: 5_086_295 });
    const greedy: FeeSchedule = {
      ...s,
      fowlex: { all: { payment: { percentBps: 10_000, flatMinor: N(5) }, payout: NO_CHARGE } },
    };
    expect(pay(N(100), greedy, "all")).toMatchObject({ fowlexCharge: N(100), net: 0 });
  });

  it("can be asked for by who paid then, whatever the schedule says now", () => {
    expect(chargesFor({ kind: "payment", amount: N(50_000), schedule, feePaidBy: "customer" }).feePaidBy).toBe(
      "customer",
    );
    expect(chargesFor({ kind: "payment", amount: N(50_000), schedule: onTop, feePaidBy: "business" })).toMatchObject({
      feePaidBy: "business",
      net: N(49_150),
    });
    // A payout's sender always pays.
    expect(send(N(1_000), onTop).feePaidBy).toBe("business");
  });

  it("settles at the bill whatever Paystack's real fee was, the difference on Fowlex's side", () => {
    const asked = pay(N(50_000), s, "growth");
    // Paystack kept a kobo more than the estimate: the customer still paid what was asked.
    const landed = withPaystackFee(asked, 86_296, { paid: 5_086_295 });
    expect(landed).toMatchObject({ amount: N(50_000), paystackFee: 86_296, net: N(49_500), total: 5_086_295 });
    expect(landed.lines.find((l) => l.key === "total")!.amount).toBe(5_086_295);
    // Paid more than asked (a kobo of Paystack's rounding, or a customer's extra): the business's.
    expect(withPaystackFee(asked, 86_296, { paid: 5_086_296 })).toMatchObject({ amount: 5_000_001, net: 4_950_001 });
    // No `paid`: what was asked.
    expect(withPaystackFee(asked, 86_295).total).toBe(5_086_295);
    // A top-up: no charge of Fowlex's, the whole amount to the wallet.
    expect(withPaystackFee(asked, 86_295, { fowlex: false })).toMatchObject({ fowlexCharge: 0, net: N(50_000) });
  });

  it("falls back to the business carrying the fee when less than the bill came in", () => {
    const asked = pay(N(50_000), s, "growth");
    expect(withPaystackFee(asked, N(800), { paid: N(40_000) })).toMatchObject({
      feePaidBy: "business",
      amount: N(40_000),
      paystackFee: N(800),
      fowlexCharge: N(500),
      net: N(38_700),
      total: N(40_000),
    });
    expect(() => withPaystackFee(asked, 0, { paid: -1 })).toThrow(RangeError);
  });

  it("adds up only payments whose fee the same side pays", () => {
    const both = sumCharges([pay(N(50_000), onTop), pay(N(50_000), onTop)], "payment", "NGN");
    expect(both).toMatchObject({ feePaidBy: "customer", amount: N(100_000), total: 2 * 5_086_295, net: N(100_000) });
    expect(() => sumCharges([pay(N(1), onTop), pay(N(1))], "payment", "NGN")).toThrow(RangeError);
    expect(sumCharges([], "payment", "NGN").feePaidBy).toBe("customer");
  });
});

describe("the split of a payout", () => {
  it("adds Paystack's transfer fee at the band edges: ₦10 to ₦5,000, ₦25 to ₦50,000, ₦50 above", () => {
    expect([N(5_000), N(5_001), N(50_000), N(50_001)].map((a) => send(a).paystackFee)).toEqual([
      N(10),
      N(25),
      N(25),
      N(50),
    ]);
    expect(send(N(10_000))).toMatchObject({ net: N(10_000), total: N(10_025) });
    expect(send(0)).toMatchObject({ paystackFee: 0, total: 0 });
  });

  it("adds Fowlex's charge on top, for the plan", () => {
    const s: FeeSchedule = {
      ...schedule,
      fowlex: { growth: { payment: NO_CHARGE, payout: { percentBps: 0, flatMinor: N(20) } } },
    };
    expect(send(N(10_000), s, "growth")).toMatchObject({
      fowlexCharge: N(20),
      total: N(10_045),
      lines: [
        { key: "amount", amount: N(10_000) },
        { key: "paystack", label: "Paystack's transfer fee", amount: N(25) },
        { key: "fowlex", amount: N(20) },
        { key: "total", label: "Total", amount: N(10_045) },
      ],
    });
  });

  it("follows the schedule given, not the country's defaults", () => {
    const s: FeeSchedule = { ...schedule, transfer: [{ upToMinor: null, feeMinor: N(5) }] };
    expect(send(N(80_000), s).paystackFee).toBe(N(5));
    expect(rated(N(1_000), { percentBps: 25, flatMinor: 1 })).toBe(N(2.5) + 1);
  });
});

describe("the split once Paystack says what it took", () => {
  const withFowlex: FeeSchedule = {
    ...schedule,
    fowlex: { growth: { payment: { percentBps: 100, flatMinor: 0 }, payout: { percentBps: 0, flatMinor: N(10) } } },
  };

  it("books Paystack's real fee on a payment, Fowlex's charge kept and giving way first", () => {
    const scheduled = pay(N(50_000), withFowlex, "growth");
    expect(scheduled).toMatchObject({ paystackFee: N(850), fowlexCharge: N(500), net: N(48_650) });
    const real = withPaystackFee(scheduled, N(700));
    expect(real).toMatchObject({ paystackFee: N(700), fowlexCharge: N(500), net: N(48_800), total: N(50_000) });
    expect(real.lines.find((l) => l.key === "net")!.amount).toBe(N(48_800));
    expect(real.lines.find((l) => l.key === "paystack")!.amount).toBe(N(700));
    // A fee as big as the money leaves nothing for Fowlex or the business.
    expect(withPaystackFee(pay(N(100), withFowlex, "growth"), N(200))).toMatchObject({
      paystackFee: N(100),
      fowlexCharge: 0,
      net: 0,
    });
    // A top-up carries Paystack's fee only.
    expect(withPaystackFee(scheduled, N(850), { fowlex: false })).toMatchObject({ fowlexCharge: 0, net: N(49_150) });
  });

  it("books Paystack's real transfer fee on a payout", () => {
    const real = withPaystackFee(send(N(10_000), withFowlex, "growth"), N(30));
    expect(real).toMatchObject({ paystackFee: N(30), fowlexCharge: N(10), net: N(10_000), total: N(10_040) });
    expect(withPaystackFee(send(N(10_000)), 0, { fowlex: false }).total).toBe(N(10_000));
    expect(() => withPaystackFee(send(N(1)), -1)).toThrow(RangeError);
  });
});

describe("several movements as one split", () => {
  it("adds up a month's transfers, each with its own fee", () => {
    const all = sumCharges([send(N(4_000)), send(N(60_000))], "payout", "NGN");
    expect(all).toMatchObject({ amount: N(64_000), paystackFee: N(60), net: N(64_000), total: N(64_060) });
    expect(all.lines.map((l) => [l.key, l.amount])).toEqual([
      ["amount", N(64_000)],
      ["paystack", N(60)],
      ["fowlex", 0],
      ["total", N(64_060)],
    ]);
    expect(sumCharges([], "payout", "NGN")).toMatchObject({ amount: 0, total: 0 });
    expect(sumCharges([pay(N(50_000)), pay(N(50_000))], "payment", "NGN").lines.at(-1)).toEqual({
      key: "net",
      label: "To the wallet",
      amount: N(98_300),
    });
    expect(() => sumCharges([pay(N(1))], "payout", "NGN")).toThrow(RangeError);
  });
});

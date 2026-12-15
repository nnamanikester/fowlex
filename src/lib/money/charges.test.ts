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
const schedule = defaultSchedule(NG);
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

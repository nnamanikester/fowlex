import { afterEach, describe, expect, it } from "vitest";

import {
  addMoneyConfig,
  hasMoneyConfig,
  type MoneyConfig,
  moneyConfig,
  moneyConfigs,
  regionOfCountry,
  UnknownMoneyRegion,
  validateMoneyConfig,
} from "./countries";
import { paymentFee, transferFee, withFee } from "@/lib/paystack/fees";

const NG = { countryCode: "NG", currency: "NGN" };

/** A made-up second country: its own fee rates, bands and limits. */
const ZED: MoneyConfig = {
  countryCode: "ZZ",
  currency: "ZZD",
  minorUnits: 100,
  paymentFee: { percentBps: 290, flatMinor: 0, flatFromMinor: 0, capMinor: null },
  transferFees: [
    { upToMinor: 100_000, feeMinor: 300 },
    { upToMinor: null, feeMinor: 700 },
  ],
  withdrawal: {
    minMinor: 5_000,
    maxPerWithdrawalMinor: 2_000_000,
    maxPerDayMinor: 3_000_000,
    reviewAboveMinor: 1_000_000,
    maxPerHour: 3,
  },
  banks: { provider: "paystack", country: "zedland", currency: "ZZD" },
};

let remove: (() => void) | null = null;
afterEach(() => {
  remove?.();
  remove = null;
});

describe("money rules by country and currency", () => {
  it("has Nigeria in naira, with Paystack's Nigerian schedule and placeholder limits", () => {
    const ng = moneyConfig(NG);
    expect(ng).toMatchObject({ minorUnits: 100, banks: { provider: "paystack", country: "nigeria" } });
    expect(ng.paymentFee).toEqual({ percentBps: 150, flatMinor: 10_000, flatFromMinor: 250_000, capMinor: 200_000 });
    expect(ng.withdrawal.minMinor).toBeLessThan(ng.withdrawal.maxPerWithdrawalMinor);
    expect(regionOfCountry("NG")).toEqual(NG);
    expect(hasMoneyConfig(NG)).toBe(true);
    expect(moneyConfigs()).toContain(ng);
  });

  it("never assumes: an unknown country, or a known one in another currency, is refused", () => {
    expect(() => moneyConfig({ countryCode: "GH", currency: "GHS" })).toThrow(UnknownMoneyRegion);
    expect(() => moneyConfig({ countryCode: "NG", currency: "USD" })).toThrow("Fowlex doesn't move money in USD in NG");
    expect(hasMoneyConfig({ countryCode: "NG", currency: "USD" })).toBe(false);
    expect(() => paymentFee(100_000, { countryCode: "NG", currency: "USD" })).toThrow(UnknownMoneyRegion);
  });

  it("a made-up second country picks its own fee rates and limits", () => {
    remove = addMoneyConfig(ZED);
    const zz = { countryCode: "ZZ", currency: "ZZD" };
    expect(moneyConfig(zz).withdrawal).toEqual(ZED.withdrawal);
    // 2.9%, no flat part, no cap, where Nigeria would add ₦100 and stop at ₦2,000.
    expect(paymentFee(20_000_000, zz)).toBe(580_000);
    expect(paymentFee(20_000_000, NG)).toBe(200_000);
    expect(paymentFee(250_000, zz)).toBe(7_250);
    expect(paymentFee(250_000, NG)).toBe(13_750);
    expect(transferFee(100_000, zz)).toBe(300);
    expect(transferFee(100_001, zz)).toBe(700);
    expect(transferFee(100_001, NG)).toBe(1_000);
    const asked = withFee(100_000, zz);
    expect(asked - paymentFee(asked, zz)).toBeGreaterThanOrEqual(100_000);
    // Nigeria's rules are untouched by it, and it can't be added twice.
    expect(moneyConfig(NG).paymentFee.percentBps).toBe(150);
    expect(() => addMoneyConfig(ZED)).toThrow("already there");
    remove();
    remove = null;
    expect(hasMoneyConfig(zz)).toBe(false);
  });

  it("refuses rules that can't be right", () => {
    const bad = (change: (c: MoneyConfig) => void) => {
      const c = structuredClone(ZED);
      change(c);
      return () => validateMoneyConfig(c);
    };
    expect(bad(() => {})).not.toThrow();
    expect(bad((c) => (c.minorUnits = 0))).toThrow("Minor units");
    expect(bad((c) => (c.paymentFee.percentBps = 1.5))).toThrow("Payment fees");
    expect(bad((c) => (c.transferFees = []))).toThrow("last transfer band");
    expect(bad((c) => (c.transferFees[1].upToMinor = 200_000))).toThrow("last transfer band");
    expect(bad((c) => (c.transferFees[0].feeMinor = 2.5))).toThrow("whole minor units");
    expect(
      bad(
        (c) =>
          (c.transferFees = [
            { upToMinor: 5, feeMinor: 1 },
            { upToMinor: 5, feeMinor: 2 },
            { upToMinor: null, feeMinor: 3 },
          ]),
      ),
    ).toThrow("go up");
    expect(
      bad(
        (c) =>
          (c.transferFees = [
            { upToMinor: null, feeMinor: 1 },
            { upToMinor: null, feeMinor: 3 },
          ]),
      ),
    ).toThrow("Only the last");
    expect(bad((c) => (c.withdrawal.minMinor = 9_000_000))).toThrow("Withdrawal limits");
    expect(bad((c) => (c.withdrawal.maxPerDayMinor = -1))).toThrow("Withdrawal limits");
    expect(bad((c) => (c.withdrawal.maxPerDayMinor = 1_000_000))).toThrow("Withdrawal limits");
    expect(bad((c) => (c.withdrawal.maxPerHour = 0))).toThrow("At least one");
  });
});

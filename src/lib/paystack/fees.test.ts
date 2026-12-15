import { describe, expect, it } from "vitest";

import { paymentFee, transferFee, withFee } from "./fees";

const NG = { countryCode: "NG", currency: "NGN" };

describe("Paystack's charge on a payment", () => {
  it("is 1.5%, plus ₦100 from ₦2,500, at most ₦2,000", () => {
    expect(paymentFee(100_000, NG)).toBe(1_500);
    expect(paymentFee(249_900, NG)).toBe(3_749);
    expect(paymentFee(250_000, NG)).toBe(13_750);
    expect(paymentFee(50_000_000, NG)).toBe(200_000);
    expect(paymentFee(0, NG)).toBe(0);
    expect(() => paymentFee(1.5, NG)).toThrow("whole minor units");
  });

  it("follows a schedule Fowlex set instead of the country's", () => {
    const schedule = { percentBps: 100, flatMinor: 5_000, flatFromMinor: 100_000, capMinor: null };
    expect(paymentFee(100_000_000, NG, schedule)).toBe(1_005_000);
  });

  it("passed on, asks what Paystack's own formula asks, leaving the farm what's owed", () => {
    for (const owed of [1, 100_000, 244_000, 246_000, 1_400_000, 7_000_000, 12_000_000, 50_000_000]) {
      const asked = withFee(owed, NG);
      expect(asked - paymentFee(asked, NG)).toBeGreaterThanOrEqual(owed);
      // Never more than a kobo over what Paystack's fee on it would leave.
      expect(asked - 2 - paymentFee(asked - 2, NG)).toBeLessThan(owed);
    }
    // Real payments with Paystack's fee passed on, to the kobo: ₦2,000 (no ₦100 under ₦2,500),
    // ₦10,000, ₦17,000, ₦27,835 and ₦80,000.
    expect([200_000, 1_000_000, 1_700_000, 2_783_500, 8_000_000].map((a) => withFee(a, NG))).toEqual([
      203_046, 1_025_381, 1_736_041, 2_836_041, 8_131_980,
    ]);
    // ₦70,000: ₦71,167.52, of which Paystack keeps ₦1,167.52.
    expect(withFee(7_000_000, NG)).toBe(7_116_752);
    expect(() => withFee(100, NG, { percentBps: 10_000, flatMinor: 0, flatFromMinor: 0, capMinor: null })).toThrow(
      RangeError,
    );
    // Past ₦2,000 of charge, it's ₦2,000 on top.
    expect(withFee(50_000_000, NG)).toBe(50_200_000);
    expect(withFee(0, NG)).toBe(0);
  });
});

describe("Paystack's charge on a transfer", () => {
  it("is ₦10 up to ₦5,000, ₦25 up to ₦50,000, ₦50 above", () => {
    expect([500_000, 500_001, 5_000_000, 5_000_001].map((a) => transferFee(a, NG))).toEqual([
      1_000, 2_500, 2_500, 5_000,
    ]);
  });

  it("follows bands Fowlex set, the last open-ended", () => {
    const bands = [
      { upToMinor: 1_000, feeMinor: 1 },
      { upToMinor: null, feeMinor: 9 },
    ];
    expect([transferFee(1_000, NG, bands), transferFee(1_001, NG, bands)]).toEqual([1, 9]);
    // Bands with no open end (never saved, but read safely) fall to the last.
    expect(transferFee(5_000, NG, [{ upToMinor: 1_000, feeMinor: 4 }])).toBe(4);
  });
});

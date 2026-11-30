import { describe, expect, it } from "vitest";

import { chargeFee, withFee } from "./fees";

describe("Paystack's charge", () => {
  it("is 1.5%, plus ₦100 from ₦2,500, at most ₦2,000", () => {
    expect(chargeFee(100_000)).toBe(1_500);
    expect(chargeFee(250_000)).toBe(13_750);
    expect(chargeFee(50_000_000)).toBe(200_000);
  });

  it("passed on, leaves the farm exactly what's owed, asking no more than it must", () => {
    for (const owed of [1, 100_000, 244_000, 246_000, 1_400_000, 7_000_000, 12_000_000, 50_000_000]) {
      const asked = withFee(owed);
      expect(asked - chargeFee(asked)).toBeGreaterThanOrEqual(owed);
      expect(asked - 1 - chargeFee(asked - 1)).toBeLessThan(owed);
    }
    // ₦70,000: ₦71,167.51, of which Paystack keeps ₦1,167.51.
    expect(withFee(7_000_000)).toBe(7_116_751);
    // Past ₦2,000 of charge, it's ₦2,000 on top.
    expect(withFee(50_000_000)).toBe(50_200_000);
    expect(withFee(0)).toBe(0);
  });
});

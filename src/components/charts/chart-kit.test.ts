import { describe, expect, it } from "vitest";

import { formatValue, valueDomain } from "./chart-kit";

describe("formatValue", () => {
  it("shows kobo as naira, compact on axes", () => {
    expect(formatValue(366_000_000, "kobo")).toBe("₦3,660,000.00");
    expect(formatValue(450_000_000, "kobo", true)).toBe("₦4.5M");
  });

  it("never rounds small counts into a different number", () => {
    expect(formatValue(0.65, "count", true)).toBe("0.65");
    expect(formatValue(1.95, "count", true)).toBe("1.95");
    expect(formatValue(12_500, "count", true)).toBe("12.5K");
    expect(formatValue(1190, "count")).toBe("1,190");
  });

  it("shows a rate as a percentage, to one decimal", () => {
    expect(formatValue(66.666, "percent")).toBe("66.7%");
    expect(formatValue(50, "percent", true)).toBe("50%");
  });
});

describe("valueDomain", () => {
  it("starts money at nothing (or below) and spans at least ₦1,000", () => {
    const [min, max] = valueDomain("kobo")!;
    expect([min(0), max(0)]).toEqual([0, 100_000]);
    expect([min(-500), max(9_000_000)]).toEqual([-500, 9_000_000]);
    expect(min(200)).toBe(0);
    expect(valueDomain("count")).toBeUndefined();
  });
});

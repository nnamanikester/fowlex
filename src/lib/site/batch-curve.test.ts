import { describe, expect, it } from "vitest";

import { fcrBy, HERO_CHICKS, mortalityBy } from "./batch-curve";

describe("the site's example batch", () => {
  it("loses most birds early, about 4% by day 42, and eats more feed per kilogram as it grows", () => {
    expect(HERO_CHICKS).toBe(3000);
    expect(mortalityBy(0)).toBe(0);
    expect(mortalityBy(7)).toBeGreaterThan(0.02);
    expect(mortalityBy(42)).toBeCloseTo(0.04);
    expect(mortalityBy(43)).toBeGreaterThan(mortalityBy(42));
    expect(fcrBy(0)).toBe(1);
    expect(fcrBy(42)).toBeCloseTo(1.6);
  });
});

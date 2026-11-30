import { describe, expect, it } from "vitest";

import { breakEven } from "./break-even";

describe("breakEven", () => {
  it("spreads ₦2,500,000 spent over 950 birds of 2.1 kg: ₦2,632 a bird, ₦1,254 a kg", () => {
    expect(breakEven({ costKobo: 250_000_000, soldKobo: 0, liveBirds: 950, weightGrams: 2100 })).toEqual({
      toCoverKobo: 250_000_000,
      covered: false,
      // ₦2,631.58 and ₦1,253.13, up to the naira.
      perBirdKobo: 263_200,
      perKgKobo: 125_400,
    });
  });

  it("takes off what birds already sold for, so the rest need cover only what's left", () => {
    // ₦1,000,000 of ₦2,500,000 back from 300 birds sold: ₦1,500,000 over the 650 left.
    expect(breakEven({ costKobo: 250_000_000, soldKobo: 100_000_000, liveBirds: 650, weightGrams: null })).toEqual({
      toCoverKobo: 150_000_000,
      covered: false,
      perBirdKobo: 230_800,
      perKgKobo: null,
    });
  });

  it("says when sales have covered everything: the rest is profit at any price", () => {
    expect(breakEven({ costKobo: 100_000_000, soldKobo: 120_000_000, liveBirds: 40, weightGrams: 2500 })).toEqual({
      toCoverKobo: 0,
      covered: true,
      perBirdKobo: 0,
      perKgKobo: 0,
    });
  });

  it("has no price with no birds left, and nothing covered before anything is spent", () => {
    expect(breakEven({ costKobo: 50_000_000, soldKobo: 0, liveBirds: 0, weightGrams: 2000 })).toMatchObject({
      perBirdKobo: null,
      perKgKobo: null,
    });
    expect(breakEven({ costKobo: 0, soldKobo: 0, liveBirds: 100, weightGrams: null }).covered).toBe(false);
  });
});

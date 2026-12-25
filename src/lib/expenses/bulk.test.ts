import { describe, expect, it } from "vitest";

import { bulkPot, fitsItem, shareBulk } from "./bulk";
import { lineTotal } from "./rules";

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("sharing a bulk purchase", () => {
  it("shares by usual price × quantity, so dearer things carry more", () => {
    // ₦10,000: 4 sachets at ₦1,500 (₦6,000 worth) and 2 bottles at ₦500 (₦1,000 worth): 6 to 1.
    const shares = shareBulk(1_000_000, [
      { quantity: 4, priceKobo: 150_000 },
      { quantity: 2, priceKobo: 50_000 },
    ]);
    expect(shares).toEqual([857_143, 142_857]);
    expect(sum(shares)).toBe(1_000_000);
  });

  it("shares equally, thing by thing, when any of them has no price at all", () => {
    expect(
      shareBulk(1_000_000, [
        { quantity: 4, priceKobo: 150_000 },
        { quantity: 10, priceKobo: null },
      ]),
    ).toEqual([500_000, 500_000]);
    // A price of nothing is no price.
    expect(
      shareBulk(900, [
        { quantity: 1, priceKobo: 0 },
        { quantity: 5, priceKobo: 10 },
        { quantity: 2, priceKobo: 7 },
      ]),
    ).toEqual([300, 300, 300]);
  });

  it("rounds each share to the kobo, halves up, and gives what's left to the largest so they add up", () => {
    // ₦10 in three: 3.33… each, the first of the largest takes the kobo left.
    expect(
      shareBulk(
        1000,
        [1, 1, 1].map(() => ({ quantity: 1, priceKobo: null })),
      ),
    ).toEqual([334, 333, 333]);
    // 2 kobo in three rounds up to 3: the largest gives one back.
    expect(
      shareBulk(
        2,
        [1, 1, 1].map(() => ({ quantity: 1, priceKobo: null })),
      ),
    ).toEqual([0, 1, 1]);
    // Halves go up: 5 by 1:1 is 2.5 each, rounded up to 3 + 3, the largest gives one back.
    expect(
      sum(
        shareBulk(5, [
          { quantity: 1, priceKobo: 1 },
          { quantity: 1, priceKobo: 1 },
        ]),
      ),
    ).toBe(5);
    // The largest share takes the rounding, not the first.
    const shares = shareBulk(1001, [
      { quantity: 1, priceKobo: 1 },
      { quantity: 1, priceKobo: 1 },
      { quantity: 1, priceKobo: 1 },
      { quantity: 3, priceKobo: 1 },
    ]);
    expect(sum(shares)).toBe(1001);
    expect(shares[3]).toBe(Math.max(...shares));
    expect(shareBulk(500, [])).toEqual([]);
  });

  it("shares only what the priced lines and delivery leave of the amount", () => {
    expect(
      bulkPot({
        amountKobo: 1_000_000,
        deliveryKobo: 50_000,
        lines: [
          { quantity: 2, unitCostKobo: 100_000 },
          { quantity: 3, unitCostKobo: 0, totalKobo: 999, bulk: true },
        ],
      }),
    ).toBe(750_000);
    expect(bulkPot({ amountKobo: 600, deliveryKobo: 0, lines: [{ quantity: 2, unitCostKobo: 300 }] })).toBe(0);
  });

  it("counts a line given whole at its total", () => {
    expect(lineTotal({ quantity: 3, unitCostKobo: 33_333, totalKobo: 100_000 })).toBe(100_000);
    expect(lineTotal({ quantity: 3, unitCostKobo: 33_333 })).toBe(99_999);
  });

  it("finds the expenses that look like they paid for a kind of stock", () => {
    const e = (categoryKey: string, category: string, boughtKinds: string[] = []) => ({
      categoryKey,
      category,
      boughtKinds,
    });
    expect(fitsItem(e("medication", "Drugs and vaccines"), "vaccine")).toBe(true);
    expect(fitsItem(e("medication", "Drugs and vaccines"), "disinfectant")).toBe(true);
    expect(fitsItem(e("c-1a2b", "Vet visits"), "medication")).toBe(true);
    expect(fitsItem(e("labour", "Labour"), "medication")).toBe(false);
    expect(fitsItem(e("feed", "Feed"), "feed")).toBe(true);
    expect(fitsItem(e("feed", "Feed"), "medication")).toBe(false);
    expect(fitsItem(e("other", "Other", ["medication"]), "vaccine")).toBe(true);
    expect(fitsItem(e("fuel", "Fuel"), "fuel")).toBe(true);
    expect(fitsItem(e("other", "Other"), "litter")).toBe(true);
    expect(fitsItem(e("c-1a2b", "Vet visits"), "feed")).toBe(false);
  });
});

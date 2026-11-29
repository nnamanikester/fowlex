import { describe, expect, it } from "vitest";

import { expectedWeight, pickPrice, projectBatch, type ProjectionInput, TYPICAL_FCR } from "./batch-projection";

// Placed on 1 Nov as day-olds, to sell at 42 days (13 Dec) at 2.2 kg. On 29 Nov it's 28 days old.
const TODAY = "2026-11-29";
const batch: ProjectionInput = {
  placedOn: "2026-11-01",
  ageAtPlacementDays: 0,
  targetSellAgeDays: 42,
  targetWeightGrams: 2200,
  placed: 1000,
  liveBirds: 1000,
  lost: 0,
  weighed: null,
  fcr: null,
  incomeKobo: 0,
  costKobo: 300_000_000, // ₦3,000,000 so far
  feedKoboPerKg: 50_000, // ₦500 a kg
  sharedKoboPerDay: 1_000_000, // ₦10,000 a day
  price: { pricing: "perKg", priceKobo: 300_000, source: "contract" }, // ₦3,000 a kg
};

describe("projectBatch", () => {
  it("works a batch on target through to its sale, as by hand", () => {
    const p = projectBatch(batch, TODAY);
    expect(p).toMatchObject({ saleOn: "2026-12-13", daysLeft: 14, birdsAtSale: 1000, survivalPct: 100 });
    // The Ross 308 curve scaled to 2.2 kg at day 42: 1,859 g × 2,200 ÷ 3,349 at day 28.
    expect(p.weightNowGrams).toBe(1221);
    expect(p.weightAtSaleGrams).toBe(2200);
    expect(p).toMatchObject({ growthRatio: 1, fcr: TYPICAL_FCR, fcrKnown: false });
    // 1.7 × 0.979 kg still to gain × 1,000 birds = 1,664.3 kg, at ₦500.
    expect(p.feedKg).toBe(1664.3);
    expect(p.feedKobo).toBe(83_215_000);
    expect(p.sharedKobo).toBe(14_000_000);
    // 1,000 birds × 2.2 kg × ₦3,000 = ₦6,600,000.
    expect(p.salesKobo).toBe(660_000_000);
    expect(p.costToComeKobo).toBe(97_215_000);
    expect(p.incomeKobo).toBe(660_000_000);
    expect(p.costKobo).toBe(397_215_000);
    // ₦6.6m − ₦3m − ₦832,150 feed − ₦140,000 shared.
    expect(p.profitKobo).toBe(262_785_000);
    expect(p.missing).toEqual([]);
  });

  it("carries the batch's own death rate on to the sale", () => {
    // 28 lost in 28 days of 1,000 birds: 0.1% a day, so 0.999¹⁴ of the 972 left survive.
    const p = projectBatch({ ...batch, liveBirds: 972, lost: 28 }, TODAY);
    expect(p.survivalPct).toBe(98.6);
    expect(p.birdsAtSale).toBe(958);
    // The feed is eaten by the birds between now and then.
    expect(p.feedKg).toBe(Math.round(1.7 * 0.979 * ((972 + 958) / 2) * 10) / 10);
  });

  it("moves the curve by how the batch weighs against it, and uses its own FCR", () => {
    // At day 21 the curve says 760 g; 1 kg is 32% ahead.
    expect(Math.round(expectedWeight(batch, 21))).toBe(760);
    const p = projectBatch({ ...batch, weighed: { age: 21, grams: 1000 }, fcr: 1.5 }, TODAY);
    expect(p.growthRatio).toBe(1.32);
    expect(p.weightAtSaleGrams).toBe(2895);
    expect(p).toMatchObject({ fcr: 1.5, fcrKnown: true });
    // A weight typed wrong moves it at most half again.
    expect(projectBatch({ ...batch, weighed: { age: 21, grams: 9000 } }, TODAY).growthRatio).toBe(1.5);
    expect(projectBatch({ ...batch, weighed: { age: 21, grams: 10 } }, TODAY).growthRatio).toBe(0.5);
  });

  it("sells today a batch past its sell age, with nothing more to spend", () => {
    const p = projectBatch({ ...batch, liveBirds: 400, incomeKobo: 400_000_000 }, "2026-12-20");
    expect(p).toMatchObject({ saleOn: "2026-12-20", daysLeft: 0, birdsAtSale: 400, feedKg: 0, sharedKobo: 0 });
    // A week past its sell age it has kept growing: day 49 on the curve, 4,040 g × 2,200 ÷ 3,349.
    expect(p.weightAtSaleGrams).toBe(2654);
    expect(p.incomeKobo).toBe(400_000_000 + 400 * 2654 * 300);
    // Past the end of the curve it holds at its last point.
    expect(projectBatch({ ...batch, liveBirds: 400 }, "2027-01-10").weightAtSaleGrams).toBe(2654);
  });

  it("prices per bird, and says what it couldn't price", () => {
    const perBird = projectBatch(
      { ...batch, price: { pricing: "perBird", priceKobo: 700_000, source: "list" } },
      TODAY,
    );
    expect(perBird.salesKobo).toBe(1000 * 700_000);
    const unpriced = projectBatch({ ...batch, price: null, feedKoboPerKg: null }, TODAY);
    expect(unpriced).toMatchObject({ salesKobo: 0, feedKobo: 0, missing: ["feed price", "selling price"] });
    // No birds: no loss rate to divide by, nothing to sell.
    const empty = projectBatch({ ...batch, placed: 0, liveBirds: 0, price: null }, TODAY);
    expect(empty).toMatchObject({ birdsAtSale: 0, survivalPct: 0, missing: [] });
  });

  it("counts the days in from placement for older chicks", () => {
    // Placed at 7 days old on 22 Nov: 7 days in on the 29th, sold at 42 days on 27 Dec.
    const p = projectBatch({ ...batch, placedOn: "2026-11-22", ageAtPlacementDays: 7, liveBirds: 993, lost: 7 }, TODAY);
    expect(p.saleOn).toBe("2026-12-27");
    expect(p.daysLeft).toBe(28);
    expect(p.survivalPct).toBe(Math.round(0.999 ** 28 * 1000) / 10);
  });
});

describe("pickPrice", () => {
  const list = [{ pricing: "perBird" as const, priceKobo: 700_000 }];
  it("takes the running contracts first, per kg when any are", () => {
    expect(
      pickPrice(
        [
          { pricing: "perKg", priceKobo: 300_000 },
          { pricing: "perBird", priceKobo: 900_000 },
          { pricing: "perKg", priceKobo: 320_000 },
        ],
        [],
        list,
      ),
    ).toEqual({ pricing: "perKg", priceKobo: 310_000, source: "contract" });
    expect(pickPrice([{ pricing: "perBird", priceKobo: 900_000 }], [], list)).toEqual({
      pricing: "perBird",
      priceKobo: 900_000,
      source: "contract",
    });
  });

  it("then the last 30 days' sales, a kg when they were weighed", () => {
    // 100 birds at 2 kg for ₦3,000 a kg, and 50 at 2 kg for ₦7,000 each: ₦950,000 over 300 kg.
    expect(
      pickPrice(
        [],
        [
          // A line's weight is all its birds: 100 birds of 2 kg, 50 of 2 kg.
          { pricing: "perKg", priceKobo: 300_000, birds: 100, weightGrams: 200_000 },
          { pricing: "perBird", priceKobo: 700_000, birds: 50, weightGrams: 100_000 },
        ],
        list,
      ),
    ).toEqual({ pricing: "perKg", priceKobo: 316_667, source: "recent" });
    // Not weighed: what a bird fetched.
    expect(
      pickPrice(
        [],
        [
          { pricing: "perBird", priceKobo: 700_000, birds: 30, weightGrams: 0 },
          { pricing: "perBird", priceKobo: 800_000, birds: 10, weightGrams: 0 },
        ],
        list,
      ),
    ).toEqual({ pricing: "perBird", priceKobo: 725_000, source: "recent" });
  });

  it("then the price list, else nothing", () => {
    expect(pickPrice([], [{ pricing: "perKg", priceKobo: 300_000, birds: 5, weightGrams: 0 }], list)).toEqual({
      ...list[0],
      source: "list",
    });
    expect(pickPrice([], [], [])).toBeNull();
  });
});

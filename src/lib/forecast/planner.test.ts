import { describe, expect, it } from "vitest";

import { cumulative, plan, type PlanInput } from "./planner";

// 1,000 chicks at ₦850, feed at ₦18,000 a bag, 5% lost, sold at 2.2 kg for ₦3,000 a kg, FCR 1.7,
// ₦300 a chick of drugs and labour, two batches a month and ₦400,000 of shared costs.
const base: PlanInput = {
  chicksPerBatch: 1000,
  chickKobo: 85_000,
  feedBagKobo: 1_800_000,
  deathPct: 5,
  priceKoboPerKg: 300_000,
  weightGrams: 2200,
  fcr: 1.7,
  batchesPerMonth: 2,
  otherKoboPerChick: 30_000,
  sharedKoboPerMonth: 40_000_000,
};

describe("plan", () => {
  it("works a batch and a month through, as by hand", () => {
    expect(plan(base)).toEqual({
      birdsSold: 950,
      kgSold: 2090,
      revenueKobo: 627_000_000, // 2,090 kg × ₦3,000
      chicksKobo: 85_000_000,
      feedKg: 3553, // 1.7 × 2,090 kg
      feedKobo: 255_816_000, // 3,553 kg at ₦720 a kg
      otherKobo: 30_000_000,
      batchProfitKobo: 256_184_000,
      monthRevenueKobo: 1_254_000_000,
      monthCostKobo: 781_632_000,
      monthProfitKobo: 472_368_000,
      // ₦7,816,320 of costs over 4,180 kg: ₦1,869.94 a kg, rounded up.
      breakEvenKoboPerKg: 186_994,
    });
  });

  it("lowers profit by a tenth of the feed bill when feed costs 10% more", () => {
    const before = plan(base);
    const after = plan({ ...base, feedBagKobo: base.feedBagKobo * 1.1 });
    expect(before.monthProfitKobo - after.monthProfitKobo).toBe(0.1 * before.feedKobo * base.batchesPerMonth);
  });

  it("moves with each lever the way it should", () => {
    const p = plan(base).monthProfitKobo;
    expect(plan({ ...base, chickKobo: 95_000 }).monthProfitKobo).toBe(p - 2 * 1000 * 10_000);
    expect(plan({ ...base, priceKoboPerKg: 310_000 }).monthProfitKobo).toBe(p + 2 * 2090 * 10_000);
    expect(plan({ ...base, deathPct: 10 }).monthProfitKobo).toBeLessThan(p);
    // No batches: only the shared costs, and no price that breaks even.
    expect(plan({ ...base, batchesPerMonth: 0 })).toMatchObject({
      monthProfitKobo: -40_000_000,
      breakEvenKoboPerKg: null,
    });
  });
});

describe("cumulative", () => {
  const months = ["2026-12", "2027-01", "2027-02", "2027-03"];
  it("carries profit to date on, and finds the month it's back above nothing", () => {
    expect(cumulative(-250, 100, months)).toEqual({
      points: [
        { month: "2026-12", kobo: -150 },
        { month: "2027-01", kobo: -50 },
        { month: "2027-02", kobo: 50 },
        { month: "2027-03", kobo: 150 },
      ],
      breakEven: "2027-02",
    });
    expect(cumulative(10, -5, months).breakEven).toBe("now");
    expect(cumulative(-1000, 100, months).breakEven).toBeNull();
  });
});

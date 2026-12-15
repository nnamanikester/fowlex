import { describe, expect, it } from "vitest";

import { dealApplies, priceOf, prorate } from "./price";

const GROWTH = {
  name: "Growth",
  monthlyKobo: 6_000_000,
  yearlyKobo: 60_000_000,
  farmsIncluded: 2,
  extraFarmKobo: 2_000_000,
};
const VAT = { vatOn: true, vatRate: 7.5 };

describe("priceOf", () => {
  it("the worked example: Growth, 3 farms, yearly, 20% deal, to the kobo", () => {
    const price = priceOf({
      plan: GROWTH,
      interval: "yearly",
      farms: 3,
      deal: { kind: "percent", value: 20, applies: "both" },
      settings: VAT,
    });
    expect(price).toMatchObject({
      planPrice: 60_000_000,
      extraFarmCount: 1,
      // One extra farm: ₦20,000 × 12, with the plan's yearly saving (600,000 ÷ 720,000).
      extraFarms: 20_000_000,
      base: 80_000_000,
      discount: 16_000_000,
      afterDeal: 64_000_000,
      vat: 4_800_000,
      vatRate: 7.5,
      total: 68_800_000,
    });
    expect(price.lines).toEqual([
      { kind: "plan", label: "Growth, yearly", amount: 60_000_000 },
      { kind: "extra", label: "1 extra farm", amount: 20_000_000 },
      { kind: "deal", label: "Deal: 20% off", amount: -16_000_000 },
      { kind: "vat", label: "VAT (7.5%)", amount: 4_800_000 },
    ]);
  });

  it("monthly: the plan plus each extra farm, nothing for farms within those included", () => {
    const four = priceOf({ plan: GROWTH, interval: "monthly", farms: 4, settings: VAT });
    expect(four).toMatchObject({ extraFarmCount: 2, extraFarms: 4_000_000, base: 10_000_000, discount: 0 });
    expect(four.vat).toBe(750_000);
    expect(four.total).toBe(10_750_000);
    expect(four.lines[1].label).toBe("2 extra farms");
    const one = priceOf({ plan: GROWTH, interval: "monthly", farms: 1, settings: VAT });
    expect(one).toMatchObject({ extraFarmCount: 0, extraFarms: 0, base: 6_000_000 });
    expect(one.lines.map((l) => l.kind)).toEqual(["plan", "vat"]);
  });

  it("adds no extra farms to a plan that can't add them, or covers unlimited farms", () => {
    const starter = { ...GROWTH, name: "Starter", farmsIncluded: 1, extraFarmKobo: null };
    expect(priceOf({ plan: starter, interval: "monthly", farms: 3, settings: VAT }).extraFarms).toBe(0);
    const unlimited = { ...GROWTH, farmsIncluded: null };
    expect(priceOf({ plan: unlimited, interval: "yearly", farms: 30, settings: VAT }).extraFarms).toBe(0);
  });

  it("prices a free plan's extra farms at twelve months for a year", () => {
    const free = { name: "Deal", monthlyKobo: 0, yearlyKobo: 0, farmsIncluded: 1, extraFarmKobo: 1_000_000 };
    expect(priceOf({ plan: free, interval: "yearly", farms: 2, settings: VAT }).extraFarms).toBe(12_000_000);
  });

  it("a fixed-price deal replaces the price; one for the other interval doesn't count", () => {
    const fixed = { kind: "fixed", value: 50_000_000, applies: "yearly" } as const;
    const yearly = priceOf({ plan: GROWTH, interval: "yearly", farms: 2, deal: fixed, settings: VAT });
    expect(yearly).toMatchObject({ base: 60_000_000, afterDeal: 50_000_000, discount: 10_000_000, vat: 3_750_000 });
    expect(yearly.lines[1]).toEqual({ kind: "deal", label: "Deal: agreed price of ₦500,000", amount: -10_000_000 });
    const monthly = priceOf({ plan: GROWTH, interval: "monthly", farms: 2, deal: fixed, settings: VAT });
    expect(monthly).toMatchObject({ discount: 0, afterDeal: 6_000_000 });
    expect(dealApplies(fixed, "monthly")).toBe(false);
    expect(dealApplies(null, "monthly")).toBe(false);
    expect(dealApplies({ ...fixed, applies: "monthly" }, "monthly")).toBe(true);
  });

  it("a 100% deal makes it free, VAT and all", () => {
    const free = priceOf({
      plan: GROWTH,
      interval: "monthly",
      farms: 2,
      deal: { kind: "percent", value: 100, applies: "both" },
      settings: VAT,
    });
    expect(free).toMatchObject({ discount: 6_000_000, afterDeal: 0, vat: 0, total: 0 });
  });

  it("rounds VAT and percentages to the nearest kobo, halves up", () => {
    const odd = { name: "Odd", monthlyKobo: 333, yearlyKobo: 3_330, farmsIncluded: 1, extraFarmKobo: null };
    // 333 × 7.5% = 24.975 → 25; 333 × 15% off = 49.95 → 50.
    expect(priceOf({ plan: odd, interval: "monthly", farms: 1, settings: VAT }).vat).toBe(25);
    const deal = { kind: "percent", value: 15, applies: "both" } as const;
    expect(priceOf({ plan: odd, interval: "monthly", farms: 1, deal, settings: VAT }).afterDeal).toBe(283);
    // 2 kobo × 7.5% = 0.15 → 0; 20 × 7.5% = 1.5 → 2.
    const tiny = { ...odd, monthlyKobo: 2 };
    expect(priceOf({ plan: tiny, interval: "monthly", farms: 1, settings: VAT }).vat).toBe(0);
    expect(priceOf({ plan: { ...odd, monthlyKobo: 20 }, interval: "monthly", farms: 1, settings: VAT }).vat).toBe(2);
  });

  it("charges no VAT when it's off", () => {
    const price = priceOf({ plan: GROWTH, interval: "monthly", farms: 2, settings: { vatOn: false, vatRate: 7.5 } });
    expect(price).toMatchObject({ vat: 0, vatRate: 0, total: 6_000_000 });
    expect(price.lines.some((l) => l.kind === "vat")).toBe(false);
  });
});

describe("prorate", () => {
  const STARTER = {
    name: "Starter",
    monthlyKobo: 2_500_000,
    yearlyKobo: 25_000_000,
    farmsIncluded: 1,
    extraFarmKobo: null,
  };
  const names = { toName: "Growth", fromName: "Starter" };

  it("never pays a credit out, and works without VAT or a period", () => {
    const off = { vatOn: false, vatRate: 7.5 };
    const growth = priceOf({ plan: GROWTH, interval: "monthly", farms: 2, settings: off });
    const starter = priceOf({ plan: STARTER, interval: "monthly", farms: 1, settings: off });
    // Going down "now" would be a credit: it comes to nothing, never below.
    const down = prorate({ to: starter, from: growth, ...names, daysLeft: 10, daysInPeriod: 30 });
    expect(down).toMatchObject({ afterDeal: 0, total: 0, vat: 0, discount: 833_333 });
    expect(down.lines.map((l) => l.kind)).toEqual(["plan", "credit"]);
    const none = prorate({ to: growth, from: starter, ...names, daysLeft: 0, daysInPeriod: 0 });
    expect(none).toMatchObject({ total: 0 });
    expect(none.lines).toEqual([{ kind: "plan", label: "Growth, monthly: 0 of 0 days", amount: 0 }]);
    expect(prorate({ to: growth, from: starter, ...names, daysLeft: 1, daysInPeriod: 1 }).lines[0].label).toBe(
      "Growth, monthly: 1 of 1 day",
    );
  });
});

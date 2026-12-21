import { revalidateTag } from "next/cache";
import { describe, expect, it, vi } from "vitest";

import { compareRows, planCards } from "./plan-cards";
import { PRICING_TAG, pricingChanged, pricingPlans } from "./pricing";
import { priceOf } from "@/lib/billing/price";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { CORE_FEATURES } from "@/lib/plans/features";
import { currentPlan, updatePlan } from "@/lib/plans/service";
import { PlatformSettingsModel } from "@/models/platform-settings";
import { setupTestDb } from "@/test/db";

vi.mock("next/cache", () => ({ cacheTag: vi.fn(), cacheLife: vi.fn(), revalidateTag: vi.fn() }));

setupTestDb();

const launch = () => plansMigration.up({ dryRun: false, log: () => {} });

describe("the pricing page's plans", () => {
  it("are the public plans as the console has them, with VAT as Fowlex charges it", async () => {
    await launch();
    await PlatformSettingsModel.updateOne(
      { key: "platform" },
      { $set: { vatOn: true, vatRate: 7.5 } },
      { upsert: true },
    );
    const { plans, vat } = await pricingPlans();
    expect(plans.map((p) => p.key)).toEqual(["starter", "growth", "pro"]);
    expect(vat).toEqual({ vatOn: true, vatRate: 7.5 });
  });

  it("change with the console: a new price shows, and a hidden plan is gone", async () => {
    await launch();
    const growth = (await currentPlan("growth"))!;
    await updatePlan("growth", { ...growth, monthlyKobo: 7_000_000 });
    const pro = (await currentPlan("pro"))!;
    await updatePlan("pro", { ...pro, public: false });
    const { plans, vat } = await pricingPlans();
    expect(plans.map((p) => p.key)).toEqual(["starter", "growth"]);
    expect(planCards(plans, vat).find((c) => c.key === "growth")!.prices.monthly.amount).toBe("₦70,000");
  });

  it("price every card as checkout charges it, and open sign-up with that plan and interval", async () => {
    await launch();
    const vat = { vatOn: true, vatRate: 7.5 };
    const { plans } = await pricingPlans();
    const cards = planCards(plans, vat);
    for (const plan of plans)
      for (const interval of ["monthly", "yearly"] as const) {
        const card = cards.find((c) => c.key === plan.key)!.prices[interval];
        const price = priceOf({ plan, interval, farms: plan.farmsIncluded ?? 1, settings: vat });
        expect(card.totalKobo, `${plan.key} ${interval}`).toBe(price.total);
        expect(card.href).toBe(`https://app.fowlex.com/auth/signup?plan=${plan.key}&interval=${interval}`);
      }
    const starter = cards[0];
    expect(starter.prices.monthly).toMatchObject({ amount: "₦25,000", per: "a month", total: "₦26,875", vat: true });
    expect(starter.prices.yearly).toMatchObject({ amount: "₦250,000", per: "a year", total: "₦268,750" });
  });
});

describe("a plan's card", () => {
  const base = {
    description: "",
    yearlySavingPercent: 0,
    extraFarmKobo: null,
    limits: { farms: 1, team: 5, houses: 10, active_batches: 10 },
    features: [...CORE_FEATURES],
    isDefault: false,
    trial: null,
  };
  const starter = {
    ...base,
    key: "starter",
    name: "Starter",
    monthlyKobo: 2_500_000,
    yearlyKobo: 25_000_000,
    farmsIncluded: 1,
    isDefault: true,
    trial: { days: 14, cardNeeded: true },
  };
  const growth = {
    ...base,
    key: "growth",
    name: "Growth",
    monthlyKobo: 6_000_000,
    yearlyKobo: 66_500_000,
    yearlySavingPercent: 8,
    farmsIncluded: 2,
    extraFarmKobo: 2_000_000,
    limits: { farms: null, team: null, houses: null, active_batches: 1 },
    features: [...CORE_FEATURES, "payroll", "online_payments"] as typeof base.features,
    trial: { days: 30, cardNeeded: false },
  };
  const cards = planCards([growth, starter], { vatOn: false, vatRate: 0 });

  it("goes cheapest first, marks the recommended one, and says what each adds over the one below", () => {
    expect(cards.map((c) => [c.key, c.recommended, c.below])).toEqual([
      ["starter", true, null],
      ["growth", false, "Starter"],
    ]);
    expect(cards[0].adds).toEqual([]);
    expect(cards[1].adds).toEqual(["Online payments", "Payroll"]);
  });

  it("says the yearly saving, the trial, the farms and the limits plainly", () => {
    expect(cards[0].yearlySaving).toBe("2 months free");
    expect(cards[1].yearlySaving).toBe("Save 8%");
    expect(cards[0].trial).toBe("14 days free, with a card to start");
    expect(cards[1].trial).toBe("30 days free, no card needed");
    expect(cards[0].prices.monthly.action).toBe("Add my card and start 14 days free");
    expect(cards[1].prices.yearly.action).toBe("Start my 30-day free trial");
    expect(cards[0].farms.monthly).toBe("1 farm");
    expect(cards[1].farms.monthly).toBe("2 farms included, then ₦20,000 a month for each one more");
    expect(cards[1].farms.yearly).toBe("2 farms included, then ₦221,666.67 a year for each one more");
    expect(cards[0].limits).toEqual(["Up to 5 people on your team", "Up to 10 houses", "Up to 10 batches at a time"]);
    expect(cards[1].limits).toEqual(["Your whole team", "As many houses as you have", "1 batch at a time"]);
    // No VAT: the total is the price.
    expect(cards[1].prices.monthly).toMatchObject({ amount: "₦60,000", total: "₦60,000", vat: false });
  });

  it("has no saving when the year costs twelve months, and none for a free plan", () => {
    const flat = planCards([{ ...starter, yearlyKobo: 30_000_000 }], { vatOn: false, vatRate: 0 })[0];
    expect(flat.yearlySaving).toBeNull();
    const free = planCards([{ ...starter, monthlyKobo: 0, yearlyKobo: 0, trial: null }], {
      vatOn: false,
      vatRate: 0,
    })[0];
    expect(free.yearlySaving).toBeNull();
    expect(free.trial).toBeNull();
    expect(free.prices.monthly.action).toBe("Pay ₦0");
  });
});

describe("every plan side by side", () => {
  it("lists room to grow and what each does, cheapest first, from the plans themselves", async () => {
    await launch();
    const { plans } = await pricingPlans();
    const { plans: head, limits, features } = compareRows(plans, { vatOn: true, vatRate: 7.5 });
    expect(head.map((p) => p.key)).toEqual(["starter", "growth", "pro"]);
    const row = (label: string) => [...limits, ...features].find((r) => r.label === label)!.values;
    expect(row("Farms included")).toEqual(["1", "2", "5"]);
    // Before VAT, at the monthly price, from priceOf; none where a plan sells no extra farms.
    expect(row("Each farm more, a month")).toEqual([false, "₦20,000", "₦15,000"]);
    expect(row("People on your team")).toEqual(["5", "15", "No limit"]);
    expect(row("Batches, daily log, stock, sales, invoices, expenses and reports")).toEqual([true, true, true]);
    expect(row("Payroll")).toEqual([false, true, true]);
    expect(row("Hatchery")).toEqual([false, false, true]);
    // A plan with no limit on farms says so.
    const open = compareRows([{ ...plans[0], farmsIncluded: null }], { vatOn: false, vatRate: 0 });
    expect(open.limits[0].values).toEqual(["As many as you run"]);
    expect(open.limits[1].values).toEqual([false]);
  });

  it("says who each launch plan is for; a plan of the console's own stands on its description", async () => {
    await launch();
    const { plans, vat } = await pricingPlans();
    expect(planCards(plans, vat).map((c) => c.audience)).toEqual([
      "For one farm getting its records in order.",
      "For farms that sell on credit, get paid online and pay a team.",
      "For businesses with many farms, layers or a hatchery.",
    ]);
    expect(planCards([{ ...plans[0], key: "custom" }], vat)[0].audience).toBeNull();
  });
});

describe("when the console changes plans, VAT or a switch", () => {
  it("drops the cached plans at once", () => {
    expect(pricingChanged()).toBe(true);
    expect(revalidateTag).toHaveBeenCalledWith(PRICING_TAG, { expire: 0 });
  });

  it("does nothing outside a request, where there's no cache", () => {
    vi.mocked(revalidateTag).mockImplementationOnce(() => {
      throw new Error("no store");
    });
    expect(pricingChanged()).toBe(false);
  });
});

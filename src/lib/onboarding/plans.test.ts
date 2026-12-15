import { describe, expect, it } from "vitest";

import { actionFor, bestFor, farmsFor, needsOf, planLines, priceText, signupPrice } from "./plans";
import { CORE_FEATURES, type FeatureKey } from "@/lib/plans/features";
import type { PublicPlan } from "@/lib/plans/service";

const N = (naira: number) => naira * 100;
const plan = (key: string, monthly: number, extra: Partial<PublicPlan> = {}): PublicPlan => ({
  key,
  name: key[0].toUpperCase() + key.slice(1),
  description: "",
  monthlyKobo: N(monthly),
  yearlyKobo: N(monthly * 10),
  yearlySavingPercent: 17,
  farmsIncluded: 1,
  extraFarmKobo: null,
  limits: { farms: 1, team: 3, houses: 4, active_batches: 4 },
  features: [...CORE_FEATURES],
  isDefault: false,
  trial: { days: 14, cardNeeded: false },
  ...extra,
});
const with_ = (...f: FeatureKey[]) => [...CORE_FEATURES, ...f];
const STARTER = plan("starter", 15_000);
const GROWTH = plan("growth", 35_000, {
  features: with_("online_payments", "layers", "payroll", "analytics"),
  limits: { farms: 3, team: 10, houses: 20, active_batches: 20 },
  farmsIncluded: 2,
  extraFarmKobo: N(20_000),
});
const PRO = plan("pro", 75_000, {
  features: with_("online_payments", "layers", "payroll", "analytics", "hatchery", "audit_log"),
  limits: { farms: null, team: null, houses: null, active_batches: null },
  farmsIncluded: 5,
  extraFarmKobo: N(15_000),
});
const PLANS = [PRO, STARTER, GROWTH];
const VAT = { vatOn: true, vatRate: 7.5 };

describe("the plan that fits a sign-up", () => {
  it("is the cheapest with the parts for what they keep and room for their farms", () => {
    expect(bestFor(PLANS, { keeps: ["broilers"], farms: "1" })).toEqual({
      key: "starter",
      why: "Everything a farm needs to start.",
    });
    expect(bestFor(PLANS, { keeps: ["broilers", "layers"], farms: "1" })).toEqual({
      key: "growth",
      why: "Has everything for your layers.",
    });
    expect(bestFor(PLANS, { keeps: ["broilers"], farms: "2" })).toEqual({
      key: "growth",
      why: "Room for your 2 farms.",
    });
    expect(bestFor(PLANS, { keeps: ["layers", "hatchery"], farms: "3-5" })).toEqual({
      key: "pro",
      why: "Room for your 3 farms and your layers and hatchery.",
    });
    expect(bestFor(PLANS, { keeps: ["broilers"], farms: "6+" })!.why).toBe("Room for your farms.");
  });

  it("is the biggest when none fits, and nothing when there are no plans", () => {
    expect(bestFor([STARTER, GROWTH], { keeps: ["hatchery"], farms: null })!.key).toBe("growth");
    expect(bestFor([], { keeps: ["broilers"], farms: "1" })).toBeNull();
    expect(needsOf({ keeps: [], farms: null })).toEqual({ features: [], farms: 1 });
  });
});

describe("a plan's card", () => {
  it("says what it includes in a few plain lines", () => {
    expect(planLines(STARTER, PLANS)).toEqual([
      "1 farm",
      "Up to 3 people on your team",
      "Batches, daily log, stock, sales, invoices and expenses",
    ]);
    expect(planLines(GROWTH, PLANS)).toEqual([
      "2 farms included, then ₦20,000 a month for each one more",
      "Up to 10 people on your team",
      "Everything in Starter, plus Online payments, Layers and eggs, Payroll",
    ]);
    expect(planLines(PRO, PLANS)).toEqual([
      "5 farms included, then ₦15,000 a month for each one more",
      "Your whole team",
      "Everything in Growth, plus Hatchery, Audit log",
    ]);
    expect(planLines(plan("solo", 5_000, { limits: { ...STARTER.limits, team: 1 } }), [])[1]).toBe(
      "1 person on your team",
    );
  });

  it("says what each farm more costs, for the interval, from the plan's own prices", () => {
    expect(planLines(GROWTH, PLANS, "yearly")[0]).toBe("2 farms included, then ₦200,000 a year for each one more");
    expect(planLines(plan("big", 90_000, { farmsIncluded: null }), PLANS)[0]).toBe("As many farms as you run");
    expect(planLines(plan("pair", 20_000, { farmsIncluded: 2 }), PLANS)[0]).toBe("Up to 2 farms");
  });

  it("prices a month or a year, before VAT as billing shows it, for the farms they run", () => {
    expect(priceText(STARTER, "monthly", VAT)).toEqual({ amount: "₦15,000", per: "a month", farms: null, vat: true });
    expect(priceText(STARTER, "yearly", { vatOn: false, vatRate: 0 })).toMatchObject({
      amount: "₦150,000",
      vat: false,
    });
    // Three farms on Growth: two included and one more.
    expect(priceText(GROWTH, "monthly", VAT, 3)).toMatchObject({ amount: "₦55,000", farms: "for 3 farms" });
    // Starter can't hold more than its one: priced for that one.
    expect(priceText(STARTER, "monthly", VAT, 3)).toMatchObject({ amount: "₦15,000", farms: null });
    expect(signupPrice(STARTER, "monthly", VAT).total).toBe(N(16_125));
    expect(actionFor(GROWTH, "monthly", VAT, 3).total).toBe(N(59_125));
    expect(farmsFor(PRO, 2)).toBe(5);
    expect(farmsFor(plan("any", 1, { farmsIncluded: null }), 9)).toBe(1);
  });

  it("starts a free trial, a trial once the card is checked, or pays now when the plan has no trial", () => {
    expect(actionFor(STARTER, "monthly", VAT)).toEqual({
      kind: "trial",
      label: "Start my 14-day free trial",
      days: 14,
      total: N(16_125),
    });
    expect(actionFor({ ...STARTER, trial: { days: 7, cardNeeded: true } }, "monthly", VAT)).toMatchObject({
      kind: "card",
      label: "Add my card and start 7 days free",
    });
    expect(actionFor({ ...STARTER, trial: null }, "yearly", VAT)).toEqual({
      kind: "pay",
      label: "Pay ₦161,250",
      total: N(161_250),
    });
    expect(
      actionFor({ ...STARTER, monthlyKobo: 1_000_050, trial: null }, "monthly", { vatOn: false, vatRate: 0 }).label,
    ).toBe("Pay ₦10,000.50");
  });
});

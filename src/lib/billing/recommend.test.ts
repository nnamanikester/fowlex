import { describe, expect, it } from "vitest";

import { addsOver, type LadderPlan, planUnlocking, plansAbove, recommend, unitsOf, usageLevel } from "./recommend";
import { CORE_FEATURES, type FeatureKey } from "@/lib/plans/features";

const STARTER: LadderPlan = {
  key: "starter",
  name: "Starter",
  monthlyKobo: 2_500_000,
  features: CORE_FEATURES,
  limits: { farms: 1, team: 5, houses: 10, active_batches: 10 },
};
const GROWTH: LadderPlan = {
  key: "growth",
  name: "Growth",
  monthlyKobo: 6_000_000,
  features: [...CORE_FEATURES, "payroll", "analytics"] as FeatureKey[],
  limits: { farms: null, team: 15, houses: 40, active_batches: 40 },
};
const PRO: LadderPlan = {
  key: "pro",
  name: "Pro",
  monthlyKobo: 12_000_000,
  features: [...CORE_FEATURES, "payroll", "analytics", "hatchery"] as FeatureKey[],
  limits: { farms: null, team: null, houses: null, active_batches: null },
};
// Out of order on purpose: the ladder is by price.
const PLANS = [PRO, STARTER, GROWTH];
const calm = [
  { key: "farms" as const, used: 1, limit: 3 },
  { key: "team" as const, used: 1, limit: 5 },
];

describe("the recommended plan", () => {
  it("a limit reached comes first, then one that's near", () => {
    expect(
      recommend({
        plans: PLANS,
        current: "starter",
        usage: [
          { key: "team", used: 4, limit: 5 },
          { key: "farms", used: 1, limit: 1 },
        ],
        feature: "hatchery",
      }),
    ).toEqual({ key: "growth", reason: "You've reached your plan's 1 farm. Growth has room for more.", unlocks: null });
    expect(recommend({ plans: PLANS, current: "starter", usage: [{ key: "team", used: 4, limit: 5 }] })).toEqual({
      key: "growth",
      reason: "You're using 4 of 5 people. Growth has room to grow.",
      unlocks: null,
    });
    // Past what the next plan allows: the one after it.
    expect(recommend({ plans: PLANS, current: "starter", usage: [{ key: "team", used: 20, limit: 5 }] })?.key).toBe(
      "pro",
    );
    // Nothing above has room: on to the next reason.
    expect(
      recommend({ plans: [STARTER, GROWTH], current: "starter", usage: [{ key: "team", used: 20, limit: 5 }] }),
    ).toMatchObject({ key: "growth", reason: "The next step up from Starter." });
  });

  it("then a locked feature they opened, then the next plan up", () => {
    expect(recommend({ plans: PLANS, current: "starter", usage: calm, feature: "hatchery" })).toEqual({
      key: "pro",
      reason: "Unlocks Hatchery.",
      unlocks: "hatchery",
    });
    expect(recommend({ plans: PLANS, current: "starter", usage: calm, feature: "payroll" })?.key).toBe("growth");
    // A feature their plan has, or no such feature: the next plan up.
    expect(recommend({ plans: PLANS, current: "growth", usage: calm, feature: "payroll" })).toEqual({
      key: "pro",
      reason: "The next step up from Growth.",
      unlocks: null,
    });
    expect(recommend({ plans: PLANS, current: "starter", usage: [], feature: "nope" as FeatureKey })?.key).toBe(
      "growth",
    );
  });

  it("never a feature they have already, nor a plan that adds nothing they lack", () => {
    // Payroll added for them by Fowlex: nothing unlocks it; the next plan up still adds analytics.
    expect(
      recommend({
        plans: PLANS,
        current: "starter",
        usage: calm,
        feature: "payroll",
        has: [...CORE_FEATURES, "payroll"],
      }),
    ).toEqual({ key: "growth", reason: "The next step up from Starter.", unlocks: null });
    // On Growth with Pro's extras already theirs, and no limit pressing: Pro adds only limits, so it's still offered.
    expect(recommend({ plans: PLANS, current: "growth", usage: calm, feature: "payroll" })?.reason).toBe(
      "The next step up from Growth.",
    );
    const same = { ...GROWTH, key: "growth-plus", name: "Growth plus", monthlyKobo: 7_000_000 };
    expect(recommend({ plans: [STARTER, GROWTH, same], current: "growth", usage: calm })).toBeNull();
    expect(planUnlocking(PLANS, "starter", "payroll", ["payroll"])).toBeNull();
  });

  it("nothing on the top plan, a plan it can't find, or no plan", () => {
    expect(recommend({ plans: PLANS, current: "pro", usage: [] })).toBeNull();
    expect(recommend({ plans: PLANS, current: "enterprise", usage: [] })).toBeNull();
    expect(recommend({ plans: PLANS, current: null, usage: [] })).toBeNull();
  });

  it("the helpers: levels, the ladder, what unlocks a feature, and what a plan adds", () => {
    expect(usageLevel({ key: "farms", used: 5, limit: null })).toBe("ok");
    expect(usageLevel({ key: "team", used: 3, limit: 5 })).toBe("ok");
    expect(usageLevel({ key: "team", used: 8, limit: 10 })).toBe("near");
    expect(usageLevel({ key: "team", used: 11, limit: 10 })).toBe("at");
    expect(plansAbove(PLANS, null).map((p) => p.key)).toEqual(["starter", "growth", "pro"]);
    expect(planUnlocking(PLANS, null, "payroll")?.key).toBe("growth");
    expect(planUnlocking(PLANS, "pro", "payroll")).toBeNull();
    expect(planUnlocking(PLANS, "starter", null)).toBeNull();
    expect(unitsOf("active_batches", 1)).toBe("1 active batch");
    expect(addsOver(GROWTH, STARTER)).toEqual({
      features: ["payroll", "analytics"],
      limits: [
        { key: "farms", to: null },
        { key: "team", to: 15 },
        { key: "houses", to: 40 },
        { key: "active_batches", to: 40 },
      ],
    });
    expect(addsOver(STARTER, GROWTH)).toEqual({ features: [], limits: [] });
    expect(addsOver(GROWTH, null).limits).toEqual([]);
  });
});

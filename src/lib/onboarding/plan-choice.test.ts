import { describe, expect, it } from "vitest";

import { actionFor } from "./plans";
import { createPlan, publicPlans, updatePlan } from "@/lib/plans/service";
import { setupTestDb } from "@/test/db";

setupTestDb();

const VAT = { vatOn: true, vatRate: 7.5 };
const STARTER = {
  name: "Starter",
  monthlyKobo: 2_500_000,
  yearlyKobo: 25_000_000,
  farmsIncluded: 1,
  limits: { team: 5 },
  trial: { on: true, days: 14 },
};

describe("choosing a plan at sign-up", () => {
  it("offers the plans as the database has them: turning a plan's trial off in admin shows Pay instead of Start free trial", async () => {
    await createPlan(STARTER);
    await createPlan({ ...STARTER, name: "Hidden", public: false });
    const [before] = await publicPlans();
    expect(before).toMatchObject({ key: "starter", trial: { days: 14, cardNeeded: false } });
    expect(actionFor(before, "monthly", VAT).label).toBe("Start my 14-day free trial");

    // Fowlex turns the trial off in the console.
    await updatePlan("starter", { ...STARTER, trial: { on: false } });
    const plans = await publicPlans();
    expect(plans.map((p) => p.key)).toEqual(["starter"]);
    expect(plans[0].trial).toBeNull();
    expect(actionFor(plans[0], "monthly", VAT)).toEqual({ kind: "pay", label: "Pay ₦26,875", total: 2_687_500 });
  });
});

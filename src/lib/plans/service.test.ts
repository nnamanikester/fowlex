import { describe, expect, it } from "vitest";

import { CORE_FEATURES } from "./features";
import {
  anyPlans,
  assignPlan,
  createPlan,
  currentPlan,
  defaultPlan,
  farmsLimit,
  keyFrom,
  listPlans,
  planById,
  planOf,
  subscribersOf,
  updatePlan,
  validatePlan,
  yearlySaving,
} from "./service";
import { createBusiness } from "@/lib/businesses/service";
import { BusinessModel } from "@/models/business";
import { PlanModel } from "@/models/plan";
import { setupTestDb } from "@/test/db";

setupTestDb();

/** Starter as it's sold today: ₦25,000 a month, one farm. */
const STARTER = {
  name: "Starter",
  description: "One farm, the essentials.",
  monthlyKobo: 2_500_000,
  yearlyKobo: 25_000_000,
  farmsIncluded: 1,
  extraFarmKobo: null,
  limits: { team: 5, houses: 10, active_batches: 10 },
  features: [],
  trial: { on: true, days: 14, cardNeeded: false },
  public: true,
  sortOrder: 1,
  isDefault: true,
};

const planOfBusiness = async (id: unknown) => (await BusinessModel.findById(id).lean())!.planId;

describe("plans", () => {
  it("raising Starter from ₦25,000 to ₦30,000 leaves an existing Starter business on ₦25,000, and a new one gets ₦30,000", async () => {
    const first = await createPlan(STARTER);
    const existing = await createBusiness({ name: "Green Acres" });
    await assignPlan(existing._id, first.id);

    const { plan: raised, versioned } = await updatePlan("starter", { ...STARTER, monthlyKobo: 3_000_000 });
    expect(versioned).toBe(true);
    expect(raised).toMatchObject({
      key: "starter",
      version: 2,
      monthlyKobo: 3_000_000,
      current: true,
      isDefault: true,
    });

    // The existing business is still on version 1, at ₦25,000.
    expect(await planOf(existing._id)).toMatchObject({ version: 1, monthlyKobo: 2_500_000, current: false });

    // A new business given the current Starter gets ₦30,000.
    const later = await createBusiness({ name: "Harbour Birds" });
    await assignPlan(later._id, (await currentPlan("starter"))!.id);
    expect(await planOf(later._id)).toMatchObject({ version: 2, monthlyKobo: 3_000_000 });
    expect(String(await planOfBusiness(later._id))).toBe(raised.id);

    // Both versions stay; one is current, and the list shows only it.
    expect(await PlanModel.countDocuments({ key: "starter" })).toBe(2);
    expect((await listPlans()).map((p) => [p.key, p.version])).toEqual([["starter", 2]]);
    expect((await subscribersOf("starter")).map((b) => [b.name, b.version])).toEqual([
      ["Green Acres", 1],
      ["Harbour Birds", 2],
    ]);
  });

  it("changes a plan nobody is on in place", async () => {
    const plan = await createPlan(STARTER);
    const { plan: after, versioned } = await updatePlan("starter", { ...STARTER, monthlyKobo: 3_000_000 });
    expect(versioned).toBe(false);
    expect(after).toMatchObject({ id: plan.id, version: 1, monthlyKobo: 3_000_000 });
  });

  it("changes its name, trial and place in place even with businesses on it", async () => {
    const plan = await createPlan(STARTER);
    const business = await createBusiness({ name: "Green Acres" });
    await assignPlan(business._id, plan.id);
    const {
      plan: after,
      versioned,
      previous,
    } = await updatePlan("starter", {
      ...STARTER,
      name: "Starter farm",
      trial: { on: false },
      public: false,
      sortOrder: 4,
    });
    expect(versioned).toBe(false);
    expect(previous.name).toBe("Starter");
    expect(after).toMatchObject({ id: plan.id, name: "Starter farm", trial: { on: false, days: 0 }, public: false });
  });

  it("keeps one default plan", async () => {
    await createPlan(STARTER);
    const growth = await createPlan({ ...STARTER, name: "Growth", isDefault: true, sortOrder: 2 });
    expect((await defaultPlan())!.id).toBe(growth.id);
    expect((await currentPlan("starter"))!.isDefault).toBe(false);
    await updatePlan("starter", { ...STARTER, isDefault: true });
    expect((await defaultPlan())!.key).toBe("starter");
    expect((await currentPlan("growth"))!.isDefault).toBe(false);
  });

  it("refuses a second plan with the same key, and an edit of a plan that isn't there", async () => {
    await createPlan(STARTER);
    await expect(createPlan(STARTER)).rejects.toMatchObject({ status: 409, field: "name" });
    await expect(updatePlan("nope", STARTER)).rejects.toMatchObject({ status: 404 });
  });

  it("puts a business with no plan on the default, and knows when there are no plans at all", async () => {
    const business = await createBusiness({ name: "Green Acres" });
    expect(await anyPlans()).toBe(false);
    expect(await planOf(business._id)).toBeNull();
    const plan = await createPlan(STARTER);
    expect(await anyPlans()).toBe(true);
    expect((await planOf(business._id))!.id).toBe(plan.id);
    await expect(assignPlan(business._id, "not-an-id")).rejects.toMatchObject({ status: 404 });
    expect(await planById("not-an-id")).toBeNull();
  });

  it("lists plans in their order, with the yearly saving and core features always in", async () => {
    await createPlan({ ...STARTER, name: "Growth", key: "growth", sortOrder: 2, features: ["payroll"] });
    await createPlan(STARTER);
    const [starter, growth] = await listPlans();
    expect([starter.key, growth.key]).toEqual(["starter", "growth"]);
    expect(starter.features).toEqual(CORE_FEATURES);
    expect(growth.features).toEqual([...CORE_FEATURES, "payroll"]);
    expect(starter.yearlySavingPercent).toBe(17);
    expect(starter.limits).toEqual({ farms: 1, team: 5, houses: 10, active_batches: 10 });
  });
});

describe("a plan's fields", () => {
  it("are checked, each wrong one named", () => {
    const wrong = (patch: Record<string, unknown>) => {
      try {
        validatePlan({ ...STARTER, ...patch });
      } catch (error) {
        return (error as { field?: string }).field;
      }
      return null;
    };
    expect(wrong({})).toBeNull();
    expect(wrong({ name: " " })).toBe("name");
    expect(wrong({ name: "x".repeat(61) })).toBe("name");
    expect(wrong({ description: "x".repeat(301) })).toBe("description");
    expect(wrong({ monthlyKobo: 1.5 })).toBe("monthlyKobo");
    expect(wrong({ yearlyKobo: -1 })).toBe("yearlyKobo");
    expect(wrong({ farmsIncluded: 0 })).toBe("farmsIncluded");
    expect(wrong({ extraFarmKobo: "a lot" })).toBe("extraFarmKobo");
    expect(wrong({ limits: { team: 0 } })).toBe("limits.team");
    expect(wrong({ limits: { houses: -2 } })).toBe("limits.houses");
    expect(wrong({ limits: { active_batches: 2.5 } })).toBe("limits.active_batches");
    expect(wrong({ features: ["teleport"] })).toBe("features");
    expect(wrong({ trial: { on: true, days: 0 } })).toBe("trial.days");
    expect(wrong({ trial: { on: true, days: 400 } })).toBe("trial.days");
  });

  it("leave blanks unlimited, and a trial that's off has no days or card", () => {
    const values = validatePlan({
      ...STARTER,
      farmsIncluded: "",
      limits: { team: null },
      trial: { on: false, days: 30, cardNeeded: true },
      sortOrder: "first",
      public: undefined,
    });
    expect(values.farmsIncluded).toBeNull();
    expect(values.limits).toEqual({ farms: null, team: null, houses: null, active_batches: null });
    expect(values.trial).toEqual({ on: false, days: 0, cardNeeded: false });
    expect(values.sortOrder).toBe(0);
    expect(values.public).toBe(true);
    expect(validatePlan({ ...STARTER, description: undefined }).description).toBe("");
  });

  it("limit farms to those included only when no more can be bought", () => {
    expect(farmsLimit(1, null)).toBe(1);
    expect(farmsLimit(2, 2_000_000)).toBeNull();
    expect(farmsLimit(null, null)).toBeNull();
  });

  it("work out the yearly saving and a key from a name", () => {
    expect(yearlySaving(2_500_000, 25_000_000)).toBe(17);
    expect(yearlySaving(0, 0)).toBe(0);
    expect(yearlySaving(1_000, 12_000)).toBe(0);
    expect(keyFrom("Pro farms!")).toBe("pro-farms");
    expect(keyFrom("123")).toBe("plan");
  });
});

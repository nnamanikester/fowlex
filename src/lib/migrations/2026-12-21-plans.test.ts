import mongoose from "mongoose";
import { describe, expect, it } from "vitest";

import { MIGRATIONS } from "./index";
import { FIRST_PLANS, plansMigration } from "./2026-12-21-plans";
import { createBusiness } from "@/lib/businesses/service";
import { FEATURE_KEYS } from "@/lib/plans/features";
import { listPlans, planOf } from "@/lib/plans/service";
import { setupTestDb } from "@/test/db";

setupTestDb();

const plans = () => mongoose.connection.collection("plans");
const businesses = () => mongoose.connection.collection("businesses");
const run = (dryRun = false) => plansMigration.up({ dryRun, log: () => {} });

describe("the plans migration", () => {
  it("runs after the farm forecasts migration", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2026-12-21-plans")).toBe(ids.indexOf("2026-12-20-farm-forecasts") + 1);
  });

  it("seeds four plans, puts existing businesses on Pro with every feature, and changes nothing the second time", async () => {
    const farms = await createBusiness({ name: "Fowlex Farms" });
    // One from before the plan field existed at all.
    await businesses().updateOne({ _id: farms._id }, { $unset: { planId: "" } });

    // A dry run counts and changes nothing.
    expect(await run(true)).toEqual({ plansSeeded: 4, businessesOnPro: 1 });
    expect(await plans().countDocuments()).toBe(0);

    expect(await run()).toEqual({ plansSeeded: 4, businessesOnPro: 1 });
    const seeded = await listPlans();
    expect(seeded.map((p) => [p.key, p.monthlyKobo, p.yearlyKobo, p.public, p.isDefault])).toEqual([
      ["starter", 2_500_000, 25_000_000, true, true],
      ["growth", 6_000_000, 60_000_000, true, false],
      ["pro", 12_000_000, 120_000_000, true, false],
      ["enterprise", 0, 0, false, false],
    ]);
    const [starter, growth, pro, enterprise] = seeded;
    expect(starter.limits).toEqual({ farms: 1, team: 5, houses: 10, active_batches: 10 });
    expect(starter.features).toEqual(["broilers", "stock", "expenses", "sales", "invoices", "reports"]);
    expect(starter.trial).toEqual({ on: true, days: 14, cardNeeded: false });
    expect(growth).toMatchObject({ farmsIncluded: 2, extraFarmKobo: 2_000_000, limits: { team: 15 } });
    expect(growth.features).toContain("payroll");
    expect(growth.features).not.toContain("hatchery");
    expect(pro).toMatchObject({ farmsIncluded: 5, extraFarmKobo: 1_500_000, limits: { team: null } });
    expect(pro.features).toEqual(FEATURE_KEYS);
    expect(enterprise).toMatchObject({ farmsIncluded: null, trial: { on: false } });
    expect(enterprise.features).toEqual(FEATURE_KEYS);

    // Fowlex Farms is on Pro: every feature it has today.
    const on = await planOf(farms._id);
    expect(on).toMatchObject({ key: "pro", id: pro.id });
    expect(on!.features).toEqual(FEATURE_KEYS);

    // Again: nothing to do.
    expect(await run()).toEqual({ plansSeeded: 0, businessesOnPro: 0 });
    expect(await plans().countDocuments()).toBe(4);
  });

  it("never seeds over plans already there, nor moves a business already on one", async () => {
    await run();
    const starter = await plans().findOne({ key: "starter" });
    const onStarter = await createBusiness({ name: "Green Acres" });
    expect(String(onStarter.planId)).toBe(String(starter!._id)); // New businesses get the default.
    await plans().deleteMany({ key: "pro" });
    const none = await createBusiness({ name: "Harbour Birds" });
    await businesses().updateOne({ _id: none._id }, { $set: { planId: null } });
    expect(await run()).toEqual({ plansSeeded: 0, businessesOnPro: 0 });
    expect(await plans().countDocuments()).toBe(3);
    expect((await businesses().findOne({ _id: onStarter._id }))!.planId).toEqual(starter!._id);
  });

  it("does nothing to businesses on an empty database but seed the plans", async () => {
    expect(await run()).toEqual({ plansSeeded: FIRST_PLANS.length, businessesOnPro: 0 });
  });
});

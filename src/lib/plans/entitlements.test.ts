import { beforeEach, describe, expect, it } from "vitest";

import { activeOverrides, allows, workOutEntitlements } from "./entitlements";
import { CORE_FEATURES, FEATURE_KEYS, UNLIMITED } from "./features";
import { requireFeature } from "./guard";
import { assignPlan, createPlan } from "./service";
import { listRuns, startRun } from "@/lib/payroll/service";
import { createEmployee } from "@/lib/people/service";
import { inBusiness } from "@/lib/tenancy/context";
import { FeatureOverrideModel } from "@/models/feature-override";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-27";
const PLAN = {
  monthlyKobo: 2_500_000,
  yearlyKobo: 25_000_000,
  farmsIncluded: 1,
  extraFarmKobo: null,
  limits: { team: 5, houses: 10, active_batches: 10 },
  trial: { on: false },
};
const STARTER = { ...PLAN, name: "Starter", features: [], isDefault: true };
const PRO = { ...PLAN, name: "Pro", features: FEATURE_KEYS, limits: {}, farmsIncluded: null };

/** Fowlex's staff switching something for a business, as the console does. */
const override = (businessId: string, fields: Record<string, unknown>) =>
  FeatureOverrideModel.create({ businessId, reason: "Agreed on the call", byName: "Ada Obi", ...fields });

let owner: ReturnType<typeof actor>;
beforeEach(async () => {
  owner = actor({ email: "a@f.com" });
  await seatActors();
});

describe("what a business may use", () => {
  it("is everything, unlimited, while no plans exist at all", async () => {
    const entitlements = await workOutEntitlements(owner.businessId);
    expect(entitlements).toMatchObject({ plan: null, everything: true, limits: UNLIMITED });
    expect(entitlements.features).toEqual(FEATURE_KEYS);
    await expect(requireFeature("hatchery", owner.businessId)).resolves.toBeDefined();
    expect((await workOutEntitlements(null)).everything).toBe(true);
  });

  it("is its plan's features and limits; with no plan of its own, the default plan's", async () => {
    await createPlan(STARTER);
    const entitlements = await workOutEntitlements(owner.businessId);
    expect(entitlements).toMatchObject({ plan: { key: "starter", version: 1 }, everything: false, extras: [] });
    expect(entitlements.features).toEqual(CORE_FEATURES);
    expect(entitlements.limits).toEqual({ farms: 1, team: 5, houses: 10, active_batches: 10 });
  });

  it("Starter with payroll switched on can run payroll; switched off, or its end passing, locks it again with nothing lost", async () => {
    const starter = await createPlan(STARTER);
    await assignPlan(owner.businessId, starter.id);
    await createEmployee(
      owner,
      { name: "Bola", payType: "monthly", rateKobo: 6_000_000, startDate: "2026-01-05" },
      TODAY,
    );

    // Starter alone: payroll is locked.
    await expect(requireFeature("payroll", owner.businessId)).rejects.toMatchObject({
      status: 403,
      code: "feature_locked",
      details: { feature: "payroll" },
    });

    // Switched on for this business: it runs.
    const on = await override(owner.businessId, { kind: "feature", key: "payroll", on: true });
    const entitlements = await workOutEntitlements(owner.businessId);
    expect(entitlements.extras).toEqual(["payroll"]);
    await requireFeature("payroll", owner.businessId);
    const run = await startRun(owner, {}, TODAY);
    expect(run.lines.map((l) => l.name)).toEqual(["Bola"]);

    // Switched off: locked again, and the run is still there.
    await FeatureOverrideModel.updateOne({ _id: on._id }, { on: false });
    await expect(requireFeature("payroll", owner.businessId)).rejects.toMatchObject({ code: "feature_locked" });
    expect((await listRuns(owner.businessId)).rows.map((r) => r.id)).toEqual([run.id]);

    // Back on until a date: once the date passes, locked again.
    await FeatureOverrideModel.updateOne({ _id: on._id }, { on: true, endsAt: new Date("2027-01-31T23:00:00Z") });
    expect(allows(await workOutEntitlements(owner.businessId, new Date("2027-01-15")), "payroll")).toBe(true);
    expect(allows(await workOutEntitlements(owner.businessId, new Date("2027-02-01")), "payroll")).toBe(false);
    expect(await activeOverrides(owner.businessId, new Date("2027-02-01"))).toEqual([]);
    expect((await listRuns(owner.businessId)).total).toBe(1);
  });

  it("Pro with the hatchery switched off can't open it", async () => {
    const pro = await createPlan(PRO);
    await assignPlan(owner.businessId, pro.id);
    await requireFeature("hatchery", owner.businessId);
    await override(owner.businessId, { kind: "feature", key: "hatchery", on: false });
    const entitlements = await workOutEntitlements(owner.businessId);
    expect(entitlements.removed).toEqual(["hatchery"]);
    await expect(requireFeature("hatchery", owner.businessId)).rejects.toMatchObject({
      status: 403,
      code: "feature_locked",
    });
    // Inside the business's own request, the business comes from it.
    await expect(inBusiness(owner.businessId, () => requireFeature("hatchery"))).rejects.toMatchObject({
      code: "feature_locked",
    });
  });

  it("takes a limit set for the business over its plan's", async () => {
    await createPlan(STARTER);
    await override(owner.businessId, { kind: "limit", key: "houses", value: 25 });
    await override(owner.businessId, { kind: "limit", key: "team", value: null });
    const { limits, overrides } = await workOutEntitlements(owner.businessId);
    expect(limits).toEqual({ farms: 1, team: null, houses: 25, active_batches: 10 });
    expect(overrides.map((o) => [o.key, o.value, o.byName])).toEqual([
      ["houses", 25, "Ada Obi"],
      ["team", null, "Ada Obi"],
    ]);
  });
});

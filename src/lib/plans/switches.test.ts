import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { beforeEach, describe, expect, it } from "vitest";

import { workOutEntitlements } from "./entitlements";
import { CORE_FEATURES, FEATURE_KEYS, FEATURES } from "./features";
import { requireFeature, requireFeatureOrPaused, requireSwitchedOn } from "./guard";
import { featureSwitches, pausedFeatures, switchedOn } from "./paused";
import { assignPlan, createPlan, publicPlans } from "./service";
import { isOn, isPlatformFeature, isSwitch, PAUSED_MESSAGE, pausedOf, SWITCH_KEYS, SWITCHES } from "./switches";
import { planChoices } from "@/lib/billing/checkout";
import { recommend } from "@/lib/billing/recommend";
import { FeatureOverrideModel } from "@/models/feature-override";
import { PlatformSettingsModel } from "@/models/platform-settings";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const PLAN = {
  monthlyKobo: 2_500_000,
  yearlyKobo: 25_000_000,
  farmsIncluded: 1,
  extraFarmKobo: null,
  limits: { team: 5, houses: 10, active_batches: 10 },
  trial: { on: false },
};
const STARTER = { ...PLAN, name: "Starter", features: [], isDefault: true };
const GROWTH = { ...PLAN, name: "Growth", monthlyKobo: 5_000_000, features: ["payroll", "hatchery"] };
const PRO = { ...PLAN, name: "Pro", monthlyKobo: 9_000_000, features: ["payroll", "hatchery", "analytics"] };

/** Fowlex's staff switching a feature for everyone, as Settings → Features saves it. */
const turn = (key: string, on: boolean) =>
  PlatformSettingsModel.updateOne(
    { key: "platform" },
    { $set: { [`featureSwitches.${key}`]: { on } } },
    { upsert: true },
  );

/** Every source file of the app, tests aside. */
function sources(dir = path.join(process.cwd(), "src")): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

/** The ways the app names a switch: switchedOn("market"), requireSwitchedOn("market"), featurePaused("market"). */
const SWITCH_NAMES = /\b(?:switchedOn|requireSwitchedOn|featurePaused)\(\s*["'`]([A-Za-z_]+)["'`]/g;
const named = (texts: string[]) => texts.flatMap((t) => [...t.matchAll(SWITCH_NAMES)].map((m) => m[1]));

let owner: ReturnType<typeof actor>;
beforeEach(async () => {
  owner = actor({ email: "a@f.com" });
  await seatActors();
});

describe("the switch catalog", () => {
  it("has a switch for every feature a plan may leave out, none for core ones, then the market", () => {
    expect(SWITCHES.filter((s) => s.group === "plans").map((s) => s.key)).toEqual(
      FEATURE_KEYS.filter((k) => !FEATURES[k].core),
    );
    for (const core of CORE_FEATURES) expect(isSwitch(core)).toBe(false);
    expect(SWITCHES.filter((s) => s.group === "platform").map((s) => s.key)).toEqual(["market"]);
    expect(new Set(SWITCH_KEYS).size).toBe(SWITCH_KEYS.length);
  });

  it("gives each a plain name and one line on what turning it off does", () => {
    for (const { label, off } of SWITCHES) {
      expect(label.length).toBeGreaterThan(2);
      expect(off).toMatch(/^[A-Z][^\n]*\.$/);
    }
  });

  it("names only switches it has, wherever the app checks one", () => {
    const texts = sources().map((f) => readFileSync(f, "utf8"));
    expect(named(texts).filter((key) => !isSwitch(key))).toEqual([]);
    // The scan itself works.
    expect(named(['await requireSwitchedOn("market")', 'switchedOn("markt")'])).toEqual(["market", "markt"]);
  });

  it("knows its keys, and reads a missing switch as on", () => {
    expect(isSwitch("market")).toBe(true);
    expect(isSwitch("payroll")).toBe(true);
    expect(isSwitch("sales")).toBe(false);
    expect(isSwitch(3)).toBe(false);
    expect(isPlatformFeature("market")).toBe(true);
    expect(isPlatformFeature("payroll")).toBe(false);
    expect(isOn(undefined, "market")).toBe(true);
    expect(isOn({ market: null }, "market")).toBe(true);
    expect(isOn({ market: { on: false } }, "market")).toBe(false);
    expect(pausedOf({ market: { on: false }, payroll: { on: true }, nonsense: { on: false } })).toEqual(["market"]);
  });

  it("reads what's saved, nothing paused until something is", async () => {
    expect(await featureSwitches()).toEqual({});
    expect(await pausedFeatures()).toEqual([]);
    await turn("market", false);
    await turn("payroll", true);
    expect(await pausedFeatures()).toEqual(["market"]);
    expect(await switchedOn("market")).toBe(false);
    expect(await switchedOn("payroll")).toBe(true);
    await expect(requireSwitchedOn("market")).rejects.toMatchObject({
      status: 403,
      code: "feature_paused",
      message: PAUSED_MESSAGE,
      details: { feature: "market" },
    });
    await turn("market", true);
    await expect(requireSwitchedOn("market")).resolves.toBeUndefined();
  });
});

describe("a feature Fowlex paused", () => {
  it("is gone for a business whose plan has it, answering feature_paused, and back as it was once on", async () => {
    const growth = await createPlan(GROWTH);
    await assignPlan(owner.businessId, growth.id);
    await turn("payroll", false);
    const paused = await workOutEntitlements(owner.businessId);
    expect(paused.features).toEqual([...CORE_FEATURES, "hatchery"]);
    expect(paused.paused).toEqual(["payroll"]);
    expect(paused.removed).toEqual([]);
    await expect(requireFeature("payroll", owner.businessId)).rejects.toMatchObject({
      status: 403,
      code: "feature_paused",
      message: "Fowlex has paused this for now. Your records are safe.",
    });
    // A feature its plan never had is still locked, not paused.
    await expect(requireFeature("analytics", owner.businessId)).rejects.toMatchObject({ code: "feature_locked" });
    // What's already a business's own (its wallet's money) stays reachable while paused, not otherwise.
    await expect(requireFeatureOrPaused("payroll", owner.businessId)).resolves.toBeTruthy();
    await expect(requireFeatureOrPaused("analytics", owner.businessId)).rejects.toMatchObject({
      code: "feature_locked",
    });

    await turn("payroll", true);
    const back = await workOutEntitlements(owner.businessId);
    expect(back.features).toContain("payroll");
    expect(back.paused).toEqual([]);
  });

  it("can't be turned back on for one business by an override", async () => {
    const starter = await createPlan(STARTER);
    await assignPlan(owner.businessId, starter.id);
    await FeatureOverrideModel.create({
      businessId: owner.businessId,
      kind: "feature",
      key: "analytics",
      on: true,
      reason: "Agreed on the call",
      byName: "Ada Obi",
    });
    expect((await workOutEntitlements(owner.businessId)).extras).toEqual(["analytics"]);
    await turn("analytics", false);
    const e = await workOutEntitlements(owner.businessId);
    expect(e.features).not.toContain("analytics");
    expect(e.extras).toEqual([]);
    await expect(requireFeature("analytics", owner.businessId)).rejects.toMatchObject({ code: "feature_paused" });
  });

  it("is paused while no plans exist, when everything else is allowed", async () => {
    await turn("hatchery", false);
    const e = await workOutEntitlements(owner.businessId);
    expect(e.everything).toBe(true);
    expect(e.features).toEqual(FEATURE_KEYS.filter((k) => k !== "hatchery"));
    expect(e.paused).toEqual(["hatchery"]);
    await expect(requireFeature("hatchery", owner.businessId)).rejects.toMatchObject({ code: "feature_paused" });
    // The market is no plan's feature: pausing it changes nothing a plan holds.
    await turn("market", false);
    expect((await workOutEntitlements(owner.businessId)).paused).toEqual(["hatchery"]);
  });

  it("isn't offered by any plan card, at sign-up or on the billing page, nor recommended for", async () => {
    const starter = await createPlan(STARTER);
    await createPlan(GROWTH);
    await createPlan(PRO);
    await assignPlan(owner.businessId, starter.id);
    await turn("hatchery", false);
    await turn("analytics", false);

    const choices = await planChoices(owner.businessId);
    expect(choices.map((c) => [c.key, c.features.filter((f) => !FEATURES[f].core)])).toEqual([
      ["starter", []],
      ["growth", ["payroll"]],
      ["pro", ["payroll"]],
    ]);
    expect((await publicPlans()).find((p) => p.key === "pro")!.features).not.toContain("hatchery");

    // Opened from a paused feature: nothing unlocks it, so the next plan up, for what it does add.
    const has = (await workOutEntitlements(owner.businessId)).features;
    const ladder = choices.map((c) => ({ ...c, limits: c.limits }));
    expect(recommend({ plans: ladder, current: "starter", usage: [], feature: "hatchery", has })).toMatchObject({
      key: "growth",
      unlocks: null,
    });
    // Pro adds nothing over Growth while analytics and hatchery are paused.
    await assignPlan(
      owner.businessId,
      (await createPlan({ ...GROWTH, name: "Growth Plus", monthlyKobo: 6_000_000 })).id,
    );
    const fromGrowth = await planChoices(owner.businessId);
    expect(
      recommend({ plans: fromGrowth, current: "growth-plus", usage: [], has: [...CORE_FEATURES, "payroll"] }),
    ).toBeNull();
  });
});

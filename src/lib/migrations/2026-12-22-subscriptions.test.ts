import mongoose from "mongoose";
import { describe, expect, it } from "vitest";

import { MIGRATIONS } from "./index";
import { plansMigration } from "./2026-12-21-plans";
import { BEFORE_BILLING, subscriptionsMigration } from "./2026-12-22-subscriptions";
import { dealAt } from "@/lib/billing/deals";
import { quoteFor } from "@/lib/billing/quote";
import { businessReadOnly, subscriptionOf } from "@/lib/billing/subscriptions";
import { createBusiness, createFarm } from "@/lib/businesses/service";
import { currentPlan } from "@/lib/plans/service";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => subscriptionsMigration.up({ dryRun, log: () => {} });

describe("the subscriptions migration", () => {
  it("runs after the plans migration", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2026-12-22-subscriptions")).toBe(ids.indexOf("2026-12-21-plans") + 1);
  });

  it("gives every business an active monthly subscription on Pro and a 100% deal, so nobody is charged by surprise", async () => {
    const farms = await createBusiness({ name: "Fowlex Farms" });
    await createFarm(farms._id, { name: "Ikorodu" });
    await createFarm(farms._id, { name: "Epe" });
    const harbour = await createBusiness({ name: "Harbour Birds" });
    await plansMigration.up({ dryRun: false, log: () => {} });
    const pro = (await currentPlan("pro"))!;

    expect(await run(true)).toEqual({ subscriptions: 2, deals: 2, noPlan: 0 });
    expect(await mongoose.connection.collection("subscriptions").countDocuments()).toBe(0);

    const before = Date.now();
    expect(await run()).toEqual({ subscriptions: 2, deals: 2, noPlan: 0 });
    const sub = (await subscriptionOf(farms._id))!;
    expect(sub).toMatchObject({ status: "active", interval: "monthly", farmsPaidFor: 2, cancelAtPeriodEnd: false });
    expect(String(sub.planId)).toBe(pro.id);
    expect(sub.currentPeriodStart!.getTime()).toBeGreaterThanOrEqual(before);
    expect(sub.nextChargeAt).toEqual(sub.currentPeriodEnd);
    expect((await subscriptionOf(harbour._id))!.farmsPaidFor).toBe(1);

    const deal = (await dealAt(farms._id))!;
    expect(deal).toMatchObject({ kind: "percent", value: 100, applies: "both", endsAt: null, reason: BEFORE_BILLING });
    // What they'd pay: nothing, VAT and all.
    const { price } = await quoteFor(farms._id, { planId: pro.id, interval: "monthly", farms: 2 });
    expect(price.total).toBe(0);
    expect(await businessReadOnly(farms._id)).toBe(false);

    // Run again: nothing more.
    expect(await run()).toEqual({ subscriptions: 0, deals: 0, noPlan: 0 });
    expect(await mongoose.connection.collection("deals").countDocuments()).toBe(2);
  });

  it("leaves a business without a plan (no plans yet) alone", async () => {
    await createBusiness({ name: "Early Birds" });
    expect(await run()).toEqual({ subscriptions: 0, deals: 0, noPlan: 1 });
  });
});

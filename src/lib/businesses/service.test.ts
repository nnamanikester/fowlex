import { describe, expect, it } from "vitest";

import { createBusiness, createFarm, uniqueSlug } from "./service";
import { BusinessModel } from "@/models/business";
import { AuditLogModel } from "@/models/audit-log";
import { SubscriptionModel } from "@/models/subscription";
import { createPlan } from "@/lib/plans/service";
import { setupTestDb } from "@/test/db";

setupTestDb();

describe("createBusiness", () => {
  it("makes a business in Nigeria, in naira, on Lagos time, with a slug from its name", async () => {
    const business = await createBusiness({ name: "  Green Acres  " });
    expect(business.toObject()).toMatchObject({
      name: "Green Acres",
      slug: "green-acres",
      status: "active",
      countryCode: "NG",
      currency: "NGN",
      timezone: "Africa/Lagos",
      locale: "en-NG",
    });
    // Logged as the business's own record.
    const row = await AuditLogModel.findOne({ businessId: business._id, model: "Business" }).lean();
    expect(row).toMatchObject({ action: "create", businessId: business._id, farmId: null, label: "Green Acres" });
  });

  it("is set up already unless it signed up, and pays for its plan the way it chose", async () => {
    expect((await createBusiness({ name: "Made by Fowlex" })).setupDoneAt).toBeInstanceOf(Date);
    await createPlan({
      name: "Starter",
      monthlyKobo: 100,
      yearlyKobo: 1000,
      farmsIncluded: 1,
      trial: { on: true, days: 14 },
    });
    const signedUp = await createBusiness({ name: "Signed Up", plan: "starter", interval: "yearly", setup: true });
    expect(signedUp.setupDoneAt).toBeNull();
    expect(await SubscriptionModel.findOne({ businessId: signedUp._id }).lean()).toMatchObject({
      interval: "yearly",
      status: "trialing",
    });
  });

  it("can take its slug from something else, like an order link it already has", async () => {
    expect((await createBusiness({ name: "Fowlex Farms", slugFrom: "fowlex" })).slug).toBe("fowlex");
  });

  it("never fixes its country or currency after the fact", async () => {
    const business = await createBusiness({ name: "Green Acres" });
    await BusinessModel.updateOne({ _id: business._id }, { $set: { currency: "USD", countryCode: "GH" } });
    expect(await BusinessModel.findById(business._id).lean()).toMatchObject({ countryCode: "NG", currency: "NGN" });
  });
});

describe("uniqueSlug", () => {
  it("adds a short tail when the name is taken, deleted businesses included", async () => {
    const first = await createBusiness({ name: "Green Acres" });
    const second = await createBusiness({ name: "Green Acres" });
    expect(second.slug).toMatch(/^green-acres-[a-z0-9]{4}$/);
    await first.softDelete();
    expect(await uniqueSlug("Green Acres")).not.toBe("green-acres");
  });

  it("falls back to 'farm' for a name with nothing to link", async () => {
    expect(await uniqueSlug("***")).toBe("farm");
  });
});

describe("createFarm", () => {
  it("makes a farm in the business, logged on both", async () => {
    const business = await createBusiness({ name: "Green Acres" });
    const farm = await createFarm(business._id, { name: "North site", state: "Ogun" });
    expect(farm.toObject()).toMatchObject({
      businessId: business._id,
      name: "North site",
      state: "Ogun",
      status: "active",
    });
    const row = await AuditLogModel.findOne({ businessId: business._id, model: "Farm" }).lean();
    expect(row).toMatchObject({ businessId: business._id, farmId: farm._id });
    await expect(createFarm("", { name: "Nowhere" })).rejects.toThrow(/businessId/);
  });
});

import { Types } from "mongoose";
import { beforeEach, describe, expect, it } from "vitest";

import { countOf, hasFeature, limitReached, requireLimit } from "./guard";
import { createPlan } from "./service";
import { createBatch } from "@/lib/batches/service";
import { createHouse } from "@/lib/houses/service";
import { FarmModel } from "@/models/farm";
import { FeatureOverrideModel } from "@/models/feature-override";
import { InviteModel } from "@/models/invite";
import { UserModel } from "@/models/user";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const STARTER = {
  name: "Starter",
  monthlyKobo: 2_500_000,
  yearlyKobo: 25_000_000,
  farmsIncluded: 1,
  extraFarmKobo: null,
  limits: { team: 2, houses: 1, active_batches: 1 },
  features: [],
  isDefault: true,
};

let owner: ReturnType<typeof actor>;
beforeEach(async () => {
  owner = actor({ email: "a@f.com" });
  await seatActors();
});

describe("limits", () => {
  it("let anything through while no plans exist", async () => {
    await createHouse(owner, { name: "House 1", capacity: 5000 });
    await expect(requireLimit("houses", owner.businessId)).resolves.toBeUndefined();
    await expect(requireLimit("farms", null)).resolves.toBeUndefined();
  });

  it("refuse one more farm, house or active batch than the plan allows, saying how many", async () => {
    await createPlan(STARTER);
    await expect(requireLimit("farms", owner.businessId)).rejects.toMatchObject({
      status: 403,
      code: "limit_reached",
      message: "Your plan allows 1 farm, and you have 1. See plans for more.",
      details: { limit: "farms", max: 1, count: 1 },
    });
    // A closed farm doesn't count.
    await FarmModel.updateOne({ _id: owner.farmId }, { status: "closed" });
    await expect(requireLimit("farms", owner.businessId)).resolves.toBeUndefined();
    await FarmModel.updateOne({ _id: owner.farmId }, { status: "active" });

    await requireLimit("houses", owner.businessId);
    const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
    await expect(requireLimit("houses", owner.businessId)).rejects.toMatchObject({
      details: { limit: "houses", max: 1, count: 1 },
    });

    expect(await countOf("active_batches", owner.businessId)).toBe(0);
    await createBatch(
      owner,
      {
        houseId: house.id,
        placedOn: "2026-10-01",
        breed: "Ross 308",
        delivered: 1000,
        pricePerChickKobo: 0,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
      },
      { confirm: true },
      "2026-11-27",
    );
    await expect(requireLimit("active_batches", owner.businessId)).rejects.toMatchObject({
      message: "Your plan allows 1 active batch, and you have 1. See plans for more.",
    });
  });

  it("count the team as people in it and invites still waiting, never customers", async () => {
    await createPlan(STARTER);
    const base = { businessId: owner.businessId, allFarms: true };
    const person = (
      email: string,
      name: string,
      role: "owner" | "staff" | "customer",
      status: "active" | "disabled" = "active",
    ) => UserModel.create({ ...base, accountId: new Types.ObjectId(), email, name, role, status });
    await person("a@f.com", "Ada", "owner");
    await person("c@f.com", "Grill", "customer");
    await person("d@f.com", "Off", "staff", "disabled");
    const invite = { businessId: owner.businessId, allFarms: true };
    const later = new Date(Date.now() + 86_400_000);
    await InviteModel.create({ ...invite, tokenHash: "b@f.com", email: "b@f.com", role: "staff", expiresAt: later });
    await InviteModel.create({
      ...invite,
      tokenHash: "e@f.com",
      email: "e@f.com",
      role: "staff",
      expiresAt: new Date(Date.now() - 1000),
    });
    await InviteModel.create({ ...invite, tokenHash: "g@f.com", email: "g@f.com", role: "customer", expiresAt: later });
    expect(await countOf("team", owner.businessId)).toBe(2);
    await expect(requireLimit("team", owner.businessId)).rejects.toMatchObject({
      message: "Your plan allows 2 people, and you have 2. See plans for more.",
    });
    // Inviting the same email again replaces its invite: no more people.
    await expect(requireLimit("team", owner.businessId, { email: "b@f.com" })).resolves.toBeUndefined();
    // Unlimited for this business.
    await FeatureOverrideModel.create({
      businessId: owner.businessId,
      kind: "limit",
      key: "team",
      value: null,
      reason: "Growing fast",
    });
    await expect(requireLimit("team", owner.businessId)).resolves.toBeUndefined();
  });

  it("word one and many, with thousands", () => {
    expect(limitReached("houses", 1_000, 1_000).message).toBe(
      "Your plan allows 1,000 houses, and you have 1,000. See plans for more.",
    );
  });
});

describe("hasFeature", () => {
  it("answers for a business, and for no business at all", async () => {
    await createPlan(STARTER);
    expect(await hasFeature(owner.businessId, "sales")).toBe(true);
    expect(await hasFeature(owner.businessId, "payroll")).toBe(false);
    expect(await hasFeature(null, "payroll")).toBe(true);
  });
});

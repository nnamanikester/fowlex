import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import {
  farmOfRecord,
  farmIdsOf,
  farmsInView,
  chooseFarm,
  moneyScopeOf,
  myFarms,
  onFarm,
  pageFarm,
  recordFarm,
  scopeOf,
} from "./service";
import { actOn } from "@/lib/auth/guard";
import { farmOptions } from "./options";
import { createFarm } from "@/lib/businesses/service";
import { BatchModel } from "@/models/batch";
import { FarmModel } from "@/models/farm";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

/** An owner on their farm, a second farm of theirs, and a farm of another business. */
async function twoFarms() {
  const owner = actor();
  const other = actor();
  await seatActors();
  const south = await createFarm(owner.businessId, { name: "South site", state: "Oyo" });
  return { owner, other, south: String(south._id) };
}

describe("the business's farms", () => {
  it("offers its working farms, oldest first, and no one else's", async () => {
    const { owner, south } = await twoFarms();
    await createFarm(owner.businessId, { name: "Old site" }).then((f) =>
      FarmModel.updateOne({ _id: f._id, businessId: owner.businessId }, { status: "closed" }),
    );
    expect((await farmOptions(owner.businessId)).map((f) => f.id)).toEqual([owner.farmId, south]);
    expect(await farmIdsOf(owner)).toEqual([owner.farmId]);
    expect(await farmIdsOf({ ...owner, allFarms: true })).toEqual([owner.farmId, south]);
  });

  it("knows what someone's sums cover", async () => {
    const owner = actor();
    await seatActors();
    expect(scopeOf(owner)).toEqual({ businessId: owner.businessId, farmId: owner.farmId });
    expect(scopeOf({ ...owner, allFarms: true })).toEqual({ businessId: owner.businessId, farmId: null });
    // A lone farm's money is the whole business's; with two, the chosen farm's.
    expect(await moneyScopeOf(owner)).toEqual({ businessId: owner.businessId, farmId: null });
    await createFarm(owner.businessId, { name: "South site" });
    expect(await moneyScopeOf(owner)).toEqual({ businessId: owner.businessId, farmId: owner.farmId });
    expect(await moneyScopeOf({ ...owner, allFarms: true })).toEqual({ businessId: owner.businessId, farmId: null });
  });

  it("checks a choice from the switcher", async () => {
    const { owner, other, south } = await twoFarms();
    expect(await chooseFarm(owner, south)).toBe(south);
    expect(await chooseFarm(owner, "all")).toBe("all");
    await expect(chooseFarm(owner, other.farmId)).rejects.toMatchObject({ status: 404 });
    await expect(chooseFarm({ ...owner, role: "manager" }, "all")).rejects.toMatchObject({ status: 403 });
    expect(await chooseFarm({ ...owner, role: "manager" }, south)).toBe(south);
    // Only their own farms: a member on the first farm can't move to the second.
    const onFirst = { ...owner, role: "staff" as const, access: { allFarms: false, farmIds: [owner.farmId] } };
    await expect(chooseFarm(onFirst, south)).rejects.toMatchObject({ status: 404 });
    expect(await chooseFarm(onFirst, owner.farmId)).toBe(owner.farmId);
    // Nor see every farm, even as an owner, when not on every farm.
    await expect(chooseFarm({ ...onFirst, role: "owner" }, "all")).rejects.toMatchObject({ status: 403 });
  });

  it("shows someone with no farm no farm's money", async () => {
    const owner = actor();
    await seatActors();
    await createFarm(owner.businessId, { name: "South site" });
    expect(await moneyScopeOf({ ...owner, farmId: "000000000000000000000000", noFarm: true })).toEqual({
      businessId: owner.businessId,
      farmId: "000000000000000000000000",
    });
  });

  it("finds which farm a record is on, for this business only", async () => {
    const { owner, other } = await twoFarms();
    const batch = await BatchModel.collection.insertOne({
      businessId: new Types.ObjectId(owner.businessId),
      farmId: new Types.ObjectId(owner.farmId),
      code: "B-1",
      deletedAt: null,
    });
    const id = String(batch.insertedId);
    expect(await farmOfRecord("Batch", id, owner.businessId)).toBe(owner.farmId);
    expect(await farmOfRecord("Batch", id, other.businessId)).toBeUndefined();
    expect(await farmOfRecord("Batch", "nope", owner.businessId)).toBeUndefined();
  });
});

describe("working on one farm while every farm is in view", () => {
  it("lists someone's farms, and those in view", async () => {
    const { owner, south } = await twoFarms();
    const all = { ...owner, allFarms: true };
    expect((await myFarms(owner)).map((f) => f.id)).toEqual([owner.farmId, south]);
    expect((await farmsInView(all)).map((f) => f.id)).toEqual([owner.farmId, south]);
    expect((await farmsInView(owner)).map((f) => f.id)).toEqual([owner.farmId]);
    expect(await farmsInView({ ...owner, noFarm: true })).toEqual([]);
    const onSouth = { ...owner, role: "staff" as const, access: { allFarms: false, farmIds: [south] } };
    expect((await myFarms(onSouth)).map((f) => f.id)).toEqual([south]);
  });

  it("opens a farm page on the farm asked for, if it's theirs, else their first", async () => {
    const { owner, other, south } = await twoFarms();
    const all = { ...owner, allFarms: true };
    const asked = await pageFarm(all, south);
    expect(asked.user).toMatchObject({ farmId: south, allFarms: false });
    expect(asked.farms?.map((f) => f.id)).toEqual([owner.farmId, south]);
    expect((await pageFarm(all, other.farmId)).user.farmId).toBe(owner.farmId);
    expect((await pageFarm(all, undefined)).user.farmId).toBe(owner.farmId);
    // One farm in view: as they are, with nothing to choose.
    expect(await pageFarm(owner, south)).toEqual({ user: owner, farms: null });
  });

  it("opens a record on its own farm, when that's one of theirs", async () => {
    const { owner, other, south } = await twoFarms();
    const batch = await BatchModel.collection.insertOne({
      businessId: new Types.ObjectId(owner.businessId),
      farmId: new Types.ObjectId(south),
      code: "B-1",
      deletedAt: null,
    });
    const id = String(batch.insertedId);
    const all = { ...owner, allFarms: true };
    expect(await recordFarm(all, "Batch", id)).toEqual(onFarm(all, south));
    expect(await recordFarm(owner, "Batch", id)).toBe(owner);
    const onFirst = { ...all, access: { allFarms: false, farmIds: [owner.farmId] } };
    expect(await recordFarm(onFirst, "Batch", id)).toBeNull();
    expect(await recordFarm({ ...other, allFarms: true }, "Batch", id)).toBeNull();
  });

  it("acts on a farm named for a request only when it's one of theirs", async () => {
    const { owner, other, south } = await twoFarms();
    const all = { ...owner, allFarms: true };
    expect(await actOn(all, null)).toBe(all);
    expect(await actOn(all, south)).toMatchObject({ farmId: south, allFarms: false });
    expect(await actOn(owner, owner.farmId)).toBe(owner);
    await expect(actOn(all, other.farmId)).rejects.toMatchObject({ status: 404, field: "farmId" });
    const onFirst = { ...owner, role: "staff" as const, access: { allFarms: false, farmIds: [owner.farmId] } };
    await expect(actOn(onFirst, south)).rejects.toMatchObject({ status: 404 });
  });
});

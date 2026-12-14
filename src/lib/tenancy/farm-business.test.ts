import mongoose, { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { businessOfFarm, forgetFarmBusinesses, remember, toObjectId } from "./farm-business";
import { oid, setupTestDb } from "@/test/db";
import { makeFarm } from "@/test/farm";

setupTestDb();
beforeEach(() => forgetFarmBusinesses());

describe("businessOfFarm", () => {
  it("answers from the farm, then from memory", async () => {
    const farm = await makeFarm({ name: "Green Acres" });
    forgetFarmBusinesses(); // Making it already asked (for its own audit row).
    const find = vi.spyOn(mongoose.connection.collection("farms"), "findOne");
    expect(await businessOfFarm(farm._id)).toEqual(farm.businessId);
    expect(await businessOfFarm(String(farm._id))).toEqual(farm.businessId);
    expect(find).toHaveBeenCalledTimes(1);
  });

  it("is null for no farm, an unknown farm, or something that isn't one id", async () => {
    expect(await businessOfFarm(null)).toBeNull();
    expect(await businessOfFarm(oid())).toBeNull();
    expect(await businessOfFarm({ $in: [oid()] })).toBeNull();
  });

  it("starts over when it holds too many", async () => {
    const farm = await makeFarm({ name: "Green Acres" });
    await businessOfFarm(farm._id);
    remember(String(oid()), oid(), 1); // Full at one: the farm above is forgotten.
    const find = vi.spyOn(mongoose.connection.collection("farms"), "findOne");
    expect(await businessOfFarm(farm._id)).toEqual(farm.businessId);
    expect(find).toHaveBeenCalledTimes(1);
  });
});

describe("toObjectId", () => {
  it("takes an id or its 24-character string, nothing else", () => {
    const id = new Types.ObjectId();
    expect(toObjectId(id)).toBe(id);
    expect(toObjectId(String(id))).toEqual(id);
    expect(toObjectId("short")).toBeNull();
    expect(toObjectId("aaaaaaaaaaaa")).toBeNull(); // 12 bytes: valid to Mongo, not a written id.
    expect(toObjectId(42)).toBeNull();
  });
});

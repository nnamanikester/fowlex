import mongoose from "mongoose";
import { describe, expect, it } from "vitest";

import { regionOfBusiness } from "./region";
import { actor } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const owner = actor();

describe("a business's money region", () => {
  it("is its own country and currency, from its record", async () => {
    expect(await regionOfBusiness(owner.businessId)).toEqual({ countryCode: "NG", currency: "NGN" });
  });

  it("is refused for a business that isn't there, or one where Fowlex doesn't move money", async () => {
    await expect(regionOfBusiness(oid())).rejects.toMatchObject({ status: 404 });
    // Written past the schema: a country Fowlex has no money rules for.
    await mongoose.connection
      .collection("businesses")
      .updateOne({ _id: new mongoose.Types.ObjectId(owner.businessId) }, { $set: { currency: "USD" } });
    await expect(regionOfBusiness(owner.businessId)).rejects.toThrow("Fowlex doesn't move money in USD in NG");
  });
});

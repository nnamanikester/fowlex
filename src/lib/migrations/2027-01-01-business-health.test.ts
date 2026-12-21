import mongoose from "mongoose";
import { describe, expect, it } from "vitest";

import { businessHealthMigration } from "./2027-01-01-business-health";
import { MIGRATIONS } from "./index";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => businessHealthMigration.up({ dryRun, log: () => {} });
const businesses = () => mongoose.connection.collection("businesses");

describe("the business health migration", () => {
  it("is listed after the feature switches migration", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2027-01-01-business-health")).toBe(ids.indexOf("2026-12-31-feature-switches") + 1);
  });

  it("works out the health of every business without it, once, and changes nothing in a dry run", async () => {
    const { insertedId: failing } = await businesses().insertOne({ name: "Failing", slug: "failing" });
    const { insertedId: quiet } = await businesses().insertOne({ name: "Quiet", slug: "quiet", health: null });
    const kept = { lastCharge: "paid", useFalling: true, at: new Date("2026-12-01T00:00:00Z") };
    const { insertedId: done } = await businesses().insertOne({ name: "Done", slug: "done", health: kept });
    await mongoose.connection.collection("billingpayments").insertOne({
      businessId: failing,
      reference: "f-1",
      kind: "subscription",
      status: "failed",
      amountKobo: 100,
      createdAt: new Date(),
      deletedAt: null,
    });

    expect(await run(true)).toEqual({ businesses: 2 });
    expect((await businesses().findOne({ _id: failing }))!.health).toBeUndefined();

    expect(await run()).toEqual({ businesses: 2 });
    expect((await businesses().findOne({ _id: failing }))!.health).toMatchObject({
      lastCharge: "failed",
      useFalling: false,
    });
    expect((await businesses().findOne({ _id: quiet }))!.health).toMatchObject({ lastCharge: null, useFalling: false });
    expect((await businesses().findOne({ _id: done }))!.health).toEqual(kept);

    expect(await run()).toEqual({ businesses: 0 });
  });
});

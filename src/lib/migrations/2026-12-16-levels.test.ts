import mongoose, { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { BUSINESS_COLLECTIONS, levelsMigration } from "./2026-12-16-levels";
import { MIGRATIONS } from "./index";
import { ALL_MODELS } from "@/models";
import { setupTestDb } from "@/test/db";

setupTestDb();

const db = () => mongoose.connection;
const run = (dryRun = false) => levelsMigration.up({ dryRun, log: () => {} });

/** A business with one farm, and records as they were before 1.3: business records on the farm. */
async function before() {
  const businessId = new Types.ObjectId();
  const farmId = new Types.ObjectId();
  await db().collection("farms").insertOne({ _id: farmId, businessId, name: "Fowlex Farms", deletedAt: null });
  // The old farm indexes, as a database from before would have them.
  await db().collection("customers").createIndex({ farmId: 1, status: 1, name: 1 });
  await db()
    .collection("customers")
    .insertMany([
      { farmId, businessId, name: "Grill House", deletedAt: null },
      { farmId, name: "From before businesses", deletedAt: null }, // No business yet: given its farm's.
    ]);
  await db().collection("invoices").insertOne({ farmId, businessId, number: "INV-2026-0001", deletedAt: null });
  await db().collection("settings").insertOne({ farmId, businessId, businessName: "Fowlex Farms" });
  await db().collection("batches").insertOne({ farmId, businessId, code: "B-1", deletedAt: null });
  return { businessId, farmId };
}

describe("the levels migration", () => {
  it("runs after the businesses migration", () => {
    expect(MIGRATIONS.map((m) => m.id).slice(0, 2)).toEqual(["2026-12-14-businesses", "2026-12-16-levels"]);
  });

  it("lists exactly the models that are the business's now", () => {
    const now = ALL_MODELS.filter(
      (m) => m.schema.pathType("businessId") === "real" && m.schema.pathType("farmId") !== "real",
    )
      .map((m) => m.collection.name)
      // A farm is the business's too, but was never on one; people and invites moved later, with
      // their accounts (2026-12-19-accounts). Forecast snapshots were the business's then, and may be
      // one farm's since (2026-12-20-farm-forecasts).
      // Feature overrides came with plans (phase 3), and subscriptions, deals, billing payments and
      // Fowlex's invoices with billing (phase 4), wallets and withdrawals (phase 5), and messages to
      // Fowlex's support (phase 6): never on a farm.
      .filter(
        (name) =>
          ![
            "farms",
            "users",
            "invites",
            "featureoverrides",
            "subscriptions",
            "deals",
            "billingpayments",
            "billinginvoices",
            "datadeletions",
            "wallets",
            "wallettransactions",
            "walletsecurities",
            "withdrawalpins",
            "withdrawals",
            "supportrequests",
            // And Fowlex's private notes on a business (phase 7): never on a farm.
            "businessnotes",
            // And Fowlex's support visits to a business (phase 7).
            "supportvisits",
            // And the record of each request about a business's data (phase 7).
            "datarequests",
            // And a business's background exports (phase 8).
            "exportjobs",
            // And counts of feature use (phase 8): never on a farm.
            "featureuses",
            // And the days people opened Fowlex (phase 12): never on a farm.
            "activitydays",
          ].includes(name),
      );
    now.push("forecastsnapshots");
    expect([...BUSINESS_COLLECTIONS].sort()).toEqual(now.sort());
  });

  it("takes business records off their farm, keeps farm records on it, and drops the farm indexes", async () => {
    const { businessId, farmId } = await before();
    const result = await run();
    expect(result.moved).toEqual({ customers: 2, invoices: 1, settings: 1 });

    const customers = await db().collection("customers").find({}).toArray();
    expect(customers.every((c) => !("farmId" in c) && String(c.businessId) === String(businessId))).toBe(true);
    expect(await db().collection("settings").findOne({})).not.toHaveProperty("farmId");
    // A batch is a farm's: untouched.
    expect((await db().collection("batches").findOne({}))?.farmId).toEqual(farmId);
    const indexes = await db().collection("customers").indexes();
    expect(indexes.some((i) => "farmId" in i.key)).toBe(false);

    // Again: nothing left to move.
    expect((await run()).moved).toEqual({});
  });

  it("merges a business's counters at the highest number", async () => {
    const businessId = new Types.ObjectId();
    await db()
      .collection("counters")
      .insertMany([
        { businessId, farmId: new Types.ObjectId(), key: "batch:2026", seq: 4 },
        { businessId, farmId: new Types.ObjectId(), key: "expense:2026", seq: 9 },
      ]);
    // As two farms' counters would be once both lose their farm (written raw: the new index forbids it).
    await db().collection("counters").dropIndexes();
    await db().collection("counters").insertOne({ businessId, key: "batch:2026", seq: 7 });
    const result = await run();
    expect(result.countersMerged).toBe(1);
    const left = await db().collection("counters").find({}).sort({ key: 1 }).toArray();
    expect(left.map((c) => [c.key, c.seq])).toEqual([
      ["batch:2026", 7],
      ["expense:2026", 9],
    ]);
  });

  it("only counts in a dry run", async () => {
    await before();
    const result = await run(true);
    expect(result.moved).toEqual({ customers: 2, invoices: 1, settings: 1 });
    expect(
      await db()
        .collection("customers")
        .countDocuments({ farmId: { $exists: true } }),
    ).toBe(2);
  });

  it("stops at a business with two settings, and at a record on a farm with no business", async () => {
    const businessId = new Types.ObjectId();
    await db().collection("settings").dropIndexes(); // As before 1.3: one per farm, not per business.
    await db()
      .collection("settings")
      .insertMany([
        { businessId, farmId: new Types.ObjectId() },
        { businessId, farmId: new Types.ObjectId() },
      ]);
    await expect(run()).rejects.toThrow(/more than one Settings/);
    await db().collection("settings").deleteMany({});

    await db().collection("customers").insertOne({ farmId: new Types.ObjectId(), name: "Lost", deletedAt: null });
    await expect(run()).rejects.toThrow(/on a farm with no business/);
  });
});

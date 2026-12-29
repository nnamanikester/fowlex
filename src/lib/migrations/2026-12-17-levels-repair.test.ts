import mongoose, { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { MIGRATIONS } from "./index";
import { levelsRepairMigration } from "./2026-12-17-levels-repair";
import { setupTestDb } from "@/test/db";

setupTestDb();

const db = () => mongoose.connection;
const run = (dryRun = false) => levelsRepairMigration.up({ dryRun, log: () => {} });

/** A business whose levels migration ran, then older code wrote a few records the old way. */
async function afterOldCode() {
  const businessId = new Types.ObjectId();
  const farmId = new Types.ObjectId();
  const real = new Types.ObjectId("6b085a1e1b75e3def366b020");
  const stray = new Types.ObjectId("6b1fd257d71413b5a65d9b6b");
  await db().collection("settings").dropIndexes();
  await db().collection("customers").dropIndexes();
  await db()
    .collection("settings")
    .insertMany([
      { _id: real, businessId, businessName: "Fowlex Farms LTD", nextInvoiceNumber: 7 },
      { _id: stray, businessId, farmId, businessName: "Fowlex Farms", nextInvoiceNumber: 1 },
    ]);
  const walkIn = new Types.ObjectId("6b09f07444ecab407ddfd168");
  const strayWalkIn = new Types.ObjectId("6b1fd268d71413b5a65d9b6d");
  await db()
    .collection("customers")
    .insertMany([
      { _id: walkIn, businessId, walkIn: true, name: "Walk-in", deletedAt: null },
      { _id: strayWalkIn, businessId, farmId, walkIn: true, name: "Walk-in", deletedAt: null },
      { businessId, name: "Grill House", deletedAt: null },
    ]);
  await db().collection("salesorders").insertOne({ businessId, customerId: strayWalkIn, number: "SO-1" });
  // An index older code's deploy built on the farm.
  await db().collection("settings").createIndex({ farmId: 1 }, { unique: true, sparse: true });
  return { businessId, real, walkIn };
}

describe("the levels repair", () => {
  it("runs right after the levels migration", () => {
    expect(MIGRATIONS.map((m) => m.id)).toEqual([
      "2026-12-14-businesses",
      "2026-12-16-levels",
      "2026-12-17-levels-repair",
      "2026-12-18-business-names",
      "2026-12-19-accounts",
      "2026-12-20-farm-forecasts",
      "2026-12-21-plans",
      "2026-12-22-subscriptions",
      "2026-12-23-duplicate-deal-payments",
      "2026-12-24-wallets",
      "2026-12-25-billing-before-ledger",
      "2026-12-26-balance-history",
      "2026-12-27-set-up",
      "2026-12-28-help-guides",
      "2026-12-29-support-desk",
      "2026-12-30-messages",
      "2026-12-31-feature-switches",
      "2027-01-01-business-health",
      "2027-01-02-today-guide",
      "2027-01-03-log-guides",
      "2027-01-04-selling-guides",
      "2027-01-05-batch-guides",
      "2027-01-07-people-guides",
      "2027-01-10-customer-guides",
      "2027-01-11-settings-guides",
      "2027-01-12-store-guides",
      "2027-01-13-counted-items",
      "2027-01-14-counted-guides",
      "2027-01-15-count-guides",
      "2027-01-16-share-guides",
      "2027-01-17-batch-feed-guides",
      "2027-01-18-store-check-guides",
      "2027-01-19-add-in-pickers-guides",
      "2027-01-20-add-more-guides",
      "2027-01-21-open-anywhere-guides",
      "2027-01-22-offline-adds-guides",
      "2027-01-23-offline-more-guides",
      "2027-01-26-counted-again",
      "2027-01-27-farm-day-guides",
    ]);
  });

  it("keeps the real settings and walk-in, moves the stray's records, and takes farms off", async () => {
    const { real, walkIn } = await afterOldCode();
    // The strays were the records with a farm: once they're gone, none is left to take it off.
    expect(await run()).toEqual({ settingsRemoved: 1, walkInsMerged: 1, unfarmed: {} });

    const settings = await db().collection("settings").find({}).toArray();
    expect(settings.map((s) => [String(s._id), s.nextInvoiceNumber])).toEqual([[String(real), 7]]);
    const walkIns = await db().collection("customers").find({ walkIn: true }).toArray();
    expect(walkIns.map((c) => String(c._id))).toEqual([String(walkIn)]);
    expect((await db().collection("salesorders").findOne({}))?.customerId).toEqual(walkIn);
    expect(
      await db()
        .collection("customers")
        .countDocuments({ farmId: { $exists: true } }),
    ).toBe(0);
    expect((await db().collection("settings").indexes()).some((i) => "farmId" in i.key)).toBe(false);

    // Again: nothing to do.
    expect(await run()).toEqual({ settingsRemoved: 0, walkInsMerged: 0, unfarmed: {} });
  });

  it("keeps the higher invoice number when the newer settings went further", async () => {
    const { businessId, real } = await afterOldCode();
    await db()
      .collection("settings")
      .updateOne({ businessName: "Fowlex Farms" }, { $set: { nextInvoiceNumber: 12 } });
    await run();
    expect(await db().collection("settings").findOne({ businessId })).toMatchObject({
      _id: real,
      nextInvoiceNumber: 12,
    });
  });

  it("only counts in a dry run, and changes nothing where the levels migration ran with its own code", async () => {
    await afterOldCode();
    // A dry run counts the strays' farms too: it hasn't removed them.
    expect(await run(true)).toEqual({ settingsRemoved: 1, walkInsMerged: 1, unfarmed: { settings: 1, customers: 1 } });
    expect(await db().collection("settings").countDocuments()).toBe(2);
    await db().dropDatabase();
    expect(await run()).toEqual({ settingsRemoved: 0, walkInsMerged: 0, unfarmed: {} });
  });
});

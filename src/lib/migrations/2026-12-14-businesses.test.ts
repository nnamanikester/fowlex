import mongoose, { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { businessesMigration, FARM_COLLECTIONS } from "./2026-12-14-businesses";
import { MIGRATIONS } from "./index";
import { runMigrations } from "./runner";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { forgetFarmBusinesses } from "@/lib/tenancy/farm-business";
import { AuditLogModel } from "@/models/audit-log";
import { BatchModel } from "@/models/batch";
import { BusinessModel } from "@/models/business";
import { setupTestDb } from "@/test/db";

setupTestDb();
beforeEach(() => forgetFarmBusinesses());

const db = () => mongoose.connection;

/** A farm and some of its records as they were before businesses: no businessId anywhere. */
async function oldFarm(name: string, settings: Record<string, unknown> | null = null) {
  const _id = new Types.ObjectId();
  await db().collection("farms").insertOne({ _id, name, deletedAt: null });
  if (settings)
    await db()
      .collection("settings")
      .insertOne({ farmId: _id, ...settings });
  await db()
    .collection("batches")
    .insertMany([
      { farmId: _id, code: "B-1", deletedAt: null },
      { farmId: _id, code: "B-2", deletedAt: new Date() }, // Soft-deleted: still stamped.
    ]);
  await db()
    .collection("users")
    .insertOne({ farmId: _id, email: `${name}@x.ng`, deletedAt: null });
  await db().collection("auditlogs").insertOne({ farmId: _id, action: "create", model: "Batch" });
  await db()
    .collection("counters")
    .insertOne({ farmId: _id, key: `batch:${name}`, seq: 2 });
  return _id;
}

const run = (dryRun = false) => businessesMigration.up({ dryRun, log: () => {} });

describe("the businesses migration", () => {
  it("is the first migration", () => {
    expect(MIGRATIONS[0]).toBe(businessesMigration);
  });

  it("covers every collection whose records belonged to a farm", () => {
    const names: readonly string[] = FARM_COLLECTIONS;
    expect(names).toEqual(
      expect.arrayContaining(["batches", "users", "auditlogs", "counters", "settings", "invoices"]),
    );
    expect(names).not.toContain("farms");
    expect(names).not.toContain("businesses");
    expect(names).not.toContain("webhookevents");
  });

  it("gives each farm a business named and linked as it shows itself, and stamps all its records", async () => {
    const fowlex = await oldFarm("Fowlex Farms", { businessName: "Fowlex Farms Ltd", shopSlug: "fowlex" });
    const plain = await oldFarm("Green Acres");

    const result = await run();
    expect(result).toMatchObject({ farms: 2, businessesCreated: 2 });
    expect(result.stamped).toMatchObject({ batches: 4, users: 2, auditlogs: 2, counters: 2, settings: 1 });

    const one = await BusinessModel.findOne({ name: "Fowlex Farms Ltd" }).setOptions(ALL_BUSINESSES).lean();
    expect(one).toMatchObject({ slug: "fowlex", countryCode: "NG", currency: "NGN", timezone: "Africa/Lagos" });
    const two = await BusinessModel.findOne({ name: "Green Acres" }).setOptions(ALL_BUSINESSES).lean();
    expect(two?.slug).toBe("green-acres");

    const farm = await db().collection("farms").findOne({ _id: fowlex });
    expect(farm?.businessId).toEqual(one!._id);
    for (const name of ["batches", "users", "auditlogs", "counters", "settings"]) {
      const rows = await db().collection(name).find({ farmId: fowlex }).toArray();
      expect(rows.every((r) => String(r.businessId) === String(one!._id))).toBe(true);
    }
    const plainBatches = await db().collection("batches").find({ farmId: plain }).toArray();
    expect(plainBatches.every((b) => String(b.businessId) === String(two!._id))).toBe(true);

    // The app reads them as before, now with their business.
    const batch = await BatchModel.findOne({ farmId: fowlex }).lean();
    expect(batch?.businessId).toEqual(one!._id);
    // The new businesses are logged as the migration's; the stamping isn't logged at all.
    const rows = await AuditLogModel.find({ model: "Business" }).setOptions(ALL_BUSINESSES).lean();
    expect(rows).toHaveLength(2);
  });

  it("changes nothing when run again, and only stamps what's new", async () => {
    const farm = await oldFarm("Fowlex Farms");
    await run();
    const again = await run();
    expect(again).toEqual({ farms: 1, businessesCreated: 0, stamped: {} });
    expect(await asPlatform(() => BusinessModel.countDocuments())).toBe(1);

    // A record written by old code meanwhile gets its business on the next run.
    await db().collection("batches").insertOne({ farmId: farm, code: "B-3", deletedAt: null });
    expect((await run()).stamped).toEqual({ batches: 1 });
  });

  it("only counts in a dry run", async () => {
    await oldFarm("Fowlex Farms");
    const log = vi.fn();
    const result = await businessesMigration.up({ dryRun: true, log });
    expect(result).toMatchObject({ businessesCreated: 1, stamped: { batches: 2, users: 1 } });
    expect(log).toHaveBeenCalledWith('Would make the business "Fowlex Farms" for the farm "Fowlex Farms"');
    expect(await asPlatform(() => BusinessModel.countDocuments())).toBe(0);
    expect(
      await db()
        .collection("batches")
        .countDocuments({ businessId: { $ne: null } }),
    ).toBe(0);
  });

  it("never gives a farm two businesses when two runs race", async () => {
    const farm = await oldFarm("Fowlex Farms");
    const real = db().collection("farms");
    const updateOne = real.updateOne.bind(real);
    // Another run links the farm between this run's read and its write.
    vi.spyOn(real, "updateOne").mockImplementationOnce(async (filter, update, options) => {
      await updateOne({ _id: farm }, { $set: { businessId: new Types.ObjectId() } });
      return updateOne(filter, update, options);
    });
    await expect(run()).rejects.toThrow('The farm "Fowlex Farms" got a business meanwhile.');
    // Its business was rolled back with the transaction.
    expect(await asPlatform(() => BusinessModel.countDocuments())).toBe(0);
  });

  it("runs through the runner at deploy time", async () => {
    await oldFarm("Fowlex Farms");
    const [outcome] = await runMigrations(MIGRATIONS);
    expect(outcome).toMatchObject({ id: "2026-12-14-businesses", status: "ran" });
  });
});

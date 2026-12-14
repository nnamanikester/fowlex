import mongoose, { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { MIGRATIONS } from "./index";
import { farmForecastsMigration } from "./2026-12-20-farm-forecasts";
import { setupTestDb } from "@/test/db";

setupTestDb();

const snapshots = () => mongoose.connection.collection("forecastsnapshots");
const run = (dryRun = false) => farmForecastsMigration.up({ dryRun, log: () => {} });

describe("the farm forecasts migration", () => {
  it("runs after the accounts migration", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2026-12-20-farm-forecasts")).toBe(ids.indexOf("2026-12-19-accounts") + 1);
  });

  it("marks older snapshots as the whole business's and drops the one-a-business index", async () => {
    const businessId = new Types.ObjectId();
    const farmId = new Types.ObjectId();
    await snapshots().createIndex({ businessId: 1, month: 1 }, { unique: true, name: "businessId_1_month_1" });
    await snapshots().insertMany([
      { businessId, month: "2026-11", points: [] },
      { businessId, month: "2026-12", points: [] },
    ]);

    // A dry run counts and changes nothing.
    expect(await run(true)).toEqual({ marked: 2, indexesDropped: 1 });
    expect(await snapshots().countDocuments({ farmId: null, businessId })).toBe(2); // missing matches null…
    expect(await snapshots().countDocuments({ farmId: { $exists: true } })).toBe(0);

    expect(await run()).toEqual({ marked: 2, indexesDropped: 1 });
    expect(await snapshots().countDocuments({ farmId: { $exists: true }, businessId })).toBe(2);
    expect((await snapshots().indexes()).some((i) => i.name === "businessId_1_month_1")).toBe(false);
    // A farm's own snapshot for the same month now fits beside the business's.
    await snapshots().insertOne({ businessId, farmId, month: "2026-12", points: [] });

    // Again: nothing left to do.
    expect(await run()).toEqual({ marked: 0, indexesDropped: 0 });
  });

  it("does nothing on an empty database", async () => {
    // Not even a collection to look in.
    await snapshots()
      .drop()
      .catch(() => undefined);
    expect(await run()).toEqual({ marked: 0, indexesDropped: 0 });
  });
});

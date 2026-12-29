import mongoose, { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { countedAgainMigration } from "./2027-01-26-counted-again";
import { MIGRATIONS } from "./index";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => countedAgainMigration.up({ dryRun, log: () => {} });
const items = () => mongoose.connection.collection("inventoryitems");

describe("migration: counted again", () => {
  it("is listed after the offline guides", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2027-01-26-counted-again")).toBeGreaterThan(ids.indexOf("2027-01-23-offline-more-guides"));
  });

  it("counts every item logged every day, changes nothing on a dry run, and is safe to run twice", async () => {
    const farmId = new Types.ObjectId();
    const add = async (name: string, logDaily: boolean) =>
      (await items().insertOne({ farmId, name, category: "feed", unit: "bag", logDaily, deletedAt: null })).insertedId;
    const logged = await add("Starter feed", true);
    const counted = await add("Finisher feed", false);
    expect(await run(true)).toEqual({ items: 1 });
    expect((await items().findOne({ _id: logged }))!.logDaily).toBe(true);
    expect(await run()).toEqual({ items: 1 });
    expect(
      (
        await items()
          .find({ _id: { $in: [logged, counted] } })
          .toArray()
      ).map((i) => i.logDaily),
    ).toEqual([false, false]);
    expect(await run()).toEqual({ items: 0 });
  });
});

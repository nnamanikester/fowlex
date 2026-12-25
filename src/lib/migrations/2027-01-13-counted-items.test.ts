import mongoose, { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { countedItemsMigration } from "./2027-01-13-counted-items";
import { MIGRATIONS } from "./index";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => countedItemsMigration.up({ dryRun, log: () => {} });
const items = () => mongoose.connection.collection("inventoryitems");
const movements = () => mongoose.connection.collection("stockmovements");
const logDailyOf = async (_id: Types.ObjectId) => (await items().findOne({ _id }))!.logDaily;

describe("migration: counted items", () => {
  it("is listed after the batch guides", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2027-01-13-counted-items")).toBeGreaterThan(ids.indexOf("2027-01-05-batch-guides"));
  });

  it("sets items by their kind, keeps logged feed logged, and is safe to run twice", async () => {
    const farmId = new Types.ObjectId();
    const add = async (name: string, category: string) =>
      (await items().insertOne({ farmId, name, nameKey: name.toLowerCase(), category, unit: "bag", deletedAt: null }))
        .insertedId;
    const loggedFeed = await add("Starter feed", "feed");
    const countedFeed = await add("Finisher feed", "feed");
    const shavings = await add("Wood shavings", "litter");
    const oldShavings = await add("Old shavings", "litter");
    const drug = await add("Amprolium", "medication");
    const eggs = await add("Eggs", "eggs");
    const chosen = await add("Charcoal", "fuel");
    await items().updateOne({ _id: chosen }, { $set: { logDaily: false } });
    const move = (itemId: Types.ObjectId, deletedAt: Date | null = null) => ({
      farmId,
      itemId,
      type: "usage",
      quantity: -1,
      source: { kind: "daily-log", id: new Types.ObjectId() },
      deletedAt,
    });
    await movements().insertMany([
      move(loggedFeed),
      move(shavings),
      // A log took from it once, then the log went: it's counted.
      move(oldShavings, new Date()),
      // A drug a log took from stays the batch's, never logged.
      move(drug),
      // Eggs come in from logs: they stay as they are.
      move(eggs),
      { farmId, itemId: countedFeed, type: "purchase", quantity: 10, source: null, deletedAt: null },
    ]);

    expect(await run(true)).toEqual({ items: 6, loggedDaily: 2 });
    expect(await logDailyOf(loggedFeed)).toBeUndefined();

    expect(await run()).toEqual({ items: 6, loggedDaily: 2 });
    expect(await logDailyOf(loggedFeed)).toBe(true);
    expect(await logDailyOf(shavings)).toBe(true);
    expect(await logDailyOf(countedFeed)).toBe(false);
    expect(await logDailyOf(oldShavings)).toBe(false);
    expect(await logDailyOf(drug)).toBe(false);
    expect(await logDailyOf(eggs)).toBe(false);
    // Already chosen: left alone.
    expect(await logDailyOf(chosen)).toBe(false);

    // A farm that switched since keeps its choice when it runs again.
    await items().updateOne({ _id: loggedFeed }, { $set: { logDaily: false } });
    expect(await run()).toEqual({ items: 0, loggedDaily: 0 });
    expect(await logDailyOf(loggedFeed)).toBe(false);
  });
});

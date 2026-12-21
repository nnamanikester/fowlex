import mongoose from "mongoose";
import { beforeEach, describe, expect, it } from "vitest";

import { featureSwitchesMigration } from "./2026-12-31-feature-switches";
import { MIGRATIONS } from "./index";
import { switchedOn } from "@/lib/plans/paused";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => featureSwitchesMigration.up({ dryRun, log: () => {} });
const settings = () => mongoose.connection.collection("platformsettings");

beforeEach(() => settings().deleteMany({}));

describe("the feature switches migration", () => {
  it("is listed after the messages migration", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2026-12-31-feature-switches")).toBe(ids.indexOf("2026-12-30-messages") + 1);
  });

  it("keeps the market off on settings already saved, leaving the rest as they were, once", async () => {
    await settings().insertOne({ key: "platform", vatRate: 5, companyName: "Fowlex Ltd" });
    expect(await switchedOn("market")).toBe(true);

    expect(await run(true)).toEqual({ market: "off" });
    expect(await switchedOn("market")).toBe(true);

    expect(await run()).toEqual({ market: "off" });
    expect(await switchedOn("market")).toBe(false);
    expect(await settings().findOne({ key: "platform" })).toMatchObject({
      vatRate: 5,
      companyName: "Fowlex Ltd",
      featureSwitches: { market: { on: false } },
    });

    // Again: nothing to do.
    expect(await run()).toEqual({ market: "kept" });
    expect(await settings().countDocuments()).toBe(1);
  });

  it("makes the settings when there are none, with the market off", async () => {
    expect(await run()).toEqual({ market: "off" });
    expect(await settings().countDocuments()).toBe(1);
    expect(await switchedOn("market")).toBe(false);
  });

  it("never undoes staff switching the market on in the console", async () => {
    await settings().insertOne({ key: "platform", featureSwitches: { market: { on: true } } });
    expect(await run()).toEqual({ market: "kept" });
    expect(await switchedOn("market")).toBe(true);
  });
});

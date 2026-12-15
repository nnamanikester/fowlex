import mongoose from "mongoose";
import { describe, expect, it } from "vitest";

import { setUpMigration } from "./2026-12-27-set-up";
import { MIGRATIONS } from "./index";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => setUpMigration.up({ dryRun, log: () => {} });
const businesses = () => mongoose.connection.collection("businesses");
const accounts = () => mongoose.connection.collection("accounts");

describe("the set-up migration", () => {
  it("is listed after the balance history migration", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2026-12-27-set-up")).toBe(ids.indexOf("2026-12-26-balance-history") + 1);
  });

  it("marks every business from before sign-up set up, and every account confirmed, leaving sign-ups as they are", async () => {
    const made = new Date("2026-01-05T09:00:00Z");
    await businesses().deleteMany({});
    const { insertedId: fowlex } = await businesses().insertOne({
      name: "Fowlex Farms",
      slug: "fowlex",
      createdAt: made,
    });
    const { insertedId: undated } = await businesses().insertOne({ name: "Old", slug: "old" });
    const { insertedId: signingUp } = await businesses().insertOne({ name: "New", slug: "new", setupDoneAt: null });
    const { insertedId: ada } = await accounts().insertOne({ email: "ada@fowlex.com", name: "Ada", createdAt: made });
    const { insertedId: bola } = await accounts().insertOne({
      email: "bola@farm.ng",
      name: "Bola",
      emailConfirmedAt: null,
    });

    expect(await run(true)).toEqual({ businesses: 2, accounts: 1 });
    expect(await businesses().findOne({ _id: fowlex })).not.toHaveProperty("setupDoneAt");

    expect(await run()).toEqual({ businesses: 2, accounts: 1 });
    expect((await businesses().findOne({ _id: fowlex }))!.setupDoneAt).toEqual(made);
    expect((await businesses().findOne({ _id: undated }))!.setupDoneAt).toBeInstanceOf(Date);
    expect((await businesses().findOne({ _id: signingUp }))!.setupDoneAt).toBeNull();
    expect((await accounts().findOne({ _id: ada }))!.emailConfirmedAt).toEqual(made);
    expect((await accounts().findOne({ _id: bola }))!.emailConfirmedAt).toBeNull();

    // Again: nothing left to mark.
    expect(await run()).toEqual({ businesses: 0, accounts: 0 });
  });
});

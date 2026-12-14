import mongoose, { model, Schema, type Model, Types } from "mongoose";
import { beforeEach, describe, expect, it } from "vitest";

import { basePlugin, type Base } from "./base";
import { businessPlugin } from "./business";
import { forgetFarmBusinesses } from "@/lib/tenancy/farm-business";
import { oid, setupTestDb } from "@/test/db";
import { makeFarm } from "@/test/farm";

setupTestDb();

// Stand-in models, so the plugin is tested on its own.
type Tray = Base & { name: string; eggs: number };
const trays = new Schema({ name: String, eggs: Number });
trays.plugin(basePlugin);
const Tray = model("TestTray", trays) as unknown as Model<Tray>;

// A record with its own farmId field, like Counter: the plugin works without basePlugin too.
type Tally = { farmId: Types.ObjectId; key: string; n: number; businessId: Types.ObjectId | null };
const tallies = new Schema({ farmId: Schema.Types.ObjectId, key: String, n: Number });
tallies.plugin(businessPlugin);
const Tally = model("TestTally", tallies) as unknown as Model<Tally>;

let farmId: Types.ObjectId;
let businessId: Types.ObjectId;
beforeEach(async () => {
  forgetFarmBusinesses();
  const farm = await makeFarm({ name: "Green Acres" });
  farmId = farm._id;
  businessId = farm.businessId;
});

describe("businessPlugin", () => {
  it("fills in the business from the farm on create and save", async () => {
    const tray = await Tray.create({ name: "A", eggs: 30, farmId });
    expect(tray.businessId).toEqual(businessId);
    expect((await Tray.findById(tray._id).lean())?.businessId).toEqual(businessId);
  });

  it("works inside a transaction, for a farm made in the same transaction", async () => {
    const created = await mongoose.connection.transaction(async (session) => {
      const { _id: b } = await makeFarm({ name: "Unused" });
      const [farm] = await mongoose.model("Farm").create([{ name: "Same txn", businessId: b }], { session });
      const [tray] = await Tray.create([{ name: "T", eggs: 1, farmId: farm._id }], { session });
      return { tray, b };
    });
    expect(created.tray.businessId).toEqual(created.b);
  });

  it("fills it in on insertMany", async () => {
    const docs = await Tray.insertMany([
      { name: "A", eggs: 1, farmId },
      { name: "B", eggs: 2, farmId },
    ]);
    expect(docs.map((d) => String(d.businessId))).toEqual([String(businessId), String(businessId)]);
  });

  it("fills it in when an upsert makes the record, and leaves an existing one alone", async () => {
    await Tally.findOneAndUpdate({ farmId, key: "batch" }, { $inc: { n: 1 } }, { upsert: true });
    await Tally.updateOne({ farmId: String(farmId), key: "egg" }, { $inc: { n: 1 } }, { upsert: true });
    const made = await Tally.find().lean();
    expect(made.map((t) => String(t.businessId))).toEqual([String(businessId), String(businessId)]);

    // Not an upsert: nothing added.
    await Tally.updateOne({ farmId, key: "batch" }, { $inc: { n: 1 } });
    expect((await Tally.findOne({ key: "batch" }).lean())?.n).toBe(2);
  });

  it("keeps a business the writer gave, and fills it in on replace", async () => {
    const other = oid();
    await Tally.findOneAndUpdate({ farmId, key: "given" }, { $set: { businessId: other } }, { upsert: true });
    expect((await Tally.findOne({ key: "given" }).lean())?.businessId).toEqual(other);
    await Tally.updateOne({ farmId, key: "on-insert" }, { $setOnInsert: { businessId: other } }, { upsert: true });
    expect((await Tally.findOne({ key: "on-insert" }).lean())?.businessId).toEqual(other);
    await Tally.findOneAndUpdate({ farmId, key: "filter", businessId: other }, { n: 1 }, { upsert: true });
    expect((await Tally.findOne({ key: "filter" }).lean())?.businessId).toEqual(other);

    const tally = await Tally.create({ farmId, key: "r", n: 1 });
    await Tally.collection.updateOne({ _id: tally._id }, { $unset: { businessId: 1 } });
    await Tally.replaceOne({ _id: tally._id }, { farmId, key: "r", n: 5 });
    expect((await Tally.findById(tally._id).lean())?.businessId).toEqual(businessId);
    // A replacement naming another business matches nothing: the record stays where it was.
    await Tally.findOneAndReplace({ _id: tally._id }, { farmId, key: "r", n: 6, businessId: other });
    expect(await Tally.findById(tally._id).lean()).toMatchObject({ n: 5, businessId });
    // One for a farm with no business is left as it is.
    await Tally.replaceOne({ _id: tally._id }, { farmId: oid(), key: "r", n: 7 });
    expect((await Tally.findById(tally._id).lean())?.n).toBe(7);
  });

  it("leaves it empty for a farm with no business, and asks again later", async () => {
    const lost = oid();
    expect((await Tray.create({ name: "Orphan", eggs: 1, farmId: lost })).businessId).toBeNull();
    await Tally.updateOne({ farmId: { $in: [lost] }, key: "x" }, { n: 1 }, { upsert: true });
    expect((await Tally.findOne({ key: "x" }).lean())?.businessId).toBeNull();

    // The farm turns up: the next record gets its business.
    const { _id: b } = await makeFarm({ name: "Late" });
    await mongoose.model("Farm").create({ _id: lost, name: "Lost", businessId: b });
    expect((await Tray.create({ name: "Found", eggs: 1, farmId: lost })).businessId).toEqual(b);
  });

  it("never lets a record move to another business, but fills in one that has none", async () => {
    const tray = await Tray.create({ name: "A", eggs: 1, farmId });
    tray.businessId = oid();
    await tray.save();
    expect((await Tray.findById(tray._id).lean())?.businessId).toEqual(businessId);
    await Tray.updateOne({ _id: tray._id }, { $set: { businessId: oid(), eggs: 3 } });
    await Tray.updateOne({ _id: tray._id }, { businessId: oid() });
    expect(await Tray.findById(tray._id).lean()).toMatchObject({ businessId, eggs: 3 });

    // A record from before businesses gets its business the next time it's saved.
    await Tray.collection.updateOne({ _id: tray._id }, { $set: { businessId: null } });
    const old = (await Tray.findById(tray._id))!;
    old.eggs = 2;
    await old.save();
    expect((await Tray.findById(tray._id).lean())?.businessId).toEqual(businessId);
  });
});

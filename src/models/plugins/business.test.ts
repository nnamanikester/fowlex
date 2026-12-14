import mongoose, { model, Schema, type Model, Types } from "mongoose";
import { beforeEach, describe, expect, it } from "vitest";

import { basePlugin, type Base } from "./base";
import { businessPlugin } from "./business";
import { NO_FARM } from "@/lib/farms/view";
import { ALL_BUSINESSES, asPlatform, inBusiness, TenantError } from "@/lib/tenancy/context";
import { forgetFarmBusinesses } from "@/lib/tenancy/farm-business";
import { BusinessModel } from "@/models/business";
import { FarmModel } from "@/models/farm";
import { oid, setupTestDb } from "@/test/db";
import { makeFarm } from "@/test/farm";

setupTestDb();

// Stand-in models, so the plugin is tested on its own.
type Tray = Base & { name: string; eggs: number };
const trays = new Schema({ name: String, eggs: Number });
trays.plugin(basePlugin);
const Tray = model("TestTray", trays) as unknown as Model<Tray>;

// A record with its own farmId field, like Counter: the plugin works without basePlugin too.
type Tally = { farmId: Types.ObjectId | null; key: string; n: number; businessId: Types.ObjectId | null };
const tallies = new Schema({ farmId: Schema.Types.ObjectId, key: String, n: Number });
tallies.plugin(businessPlugin);
const Tally = model("TestTally", tallies) as unknown as Model<Tally>;

let farmId: Types.ObjectId;
let businessId: Types.ObjectId;
/** A second business with a farm and a tray: what the first must never see. */
let other: { farmId: Types.ObjectId; businessId: Types.ObjectId; trayId: Types.ObjectId };
beforeEach(async () => {
  forgetFarmBusinesses();
  const farm = await makeFarm({ name: "Green Acres" });
  farmId = farm._id;
  businessId = farm.businessId;
  const theirs = await makeFarm({ name: "Sunrise Poultry" });
  const tray = await Tray.create({ name: "Theirs", eggs: 99, farmId: theirs._id });
  other = { farmId: theirs._id, businessId: theirs.businessId, trayId: tray._id };
});

const mine = <T>(fn: () => Promise<T>) => inBusiness(businessId, fn);

describe("businessPlugin: filling in the business", () => {
  it("fills in the business from the farm on create and save", async () => {
    const tray = await Tray.create({ name: "A", eggs: 30, farmId });
    expect(tray.businessId).toEqual(businessId);
    expect((await Tray.findOne({ _id: tray._id, farmId }).lean())?.businessId).toEqual(businessId);
  });

  it("never writes a record on NO_FARM, where someone with no farm works", async () => {
    await expect(mine(() => Tray.create({ name: "Nowhere", eggs: 1, farmId: NO_FARM }))).rejects.toThrow(TenantError);
    expect(await Tray.countDocuments({ businessId })).toBe(0);
  });

  it("works inside a transaction, for a farm made in the same transaction", async () => {
    const tray = await mongoose.connection.transaction(async (session) => {
      const [farm] = await FarmModel.create([{ name: "Same txn", businessId }], { session });
      const [made] = await Tray.create([{ name: "T", eggs: 1, farmId: farm._id }], { session });
      return made;
    });
    expect(tray.businessId).toEqual(businessId);
  });

  it("fills it in on insertMany", async () => {
    const docs = await Tray.insertMany([
      { name: "A", eggs: 1, farmId },
      { name: "B", eggs: 2, farmId },
    ]);
    expect(docs.map((d) => String(d.businessId))).toEqual([String(businessId), String(businessId)]);
  });

  it("takes the business it works for when the record has no farm", async () => {
    const tally = await mine(() => Tally.create({ key: "no-farm", n: 1 }));
    expect(tally.businessId).toEqual(businessId);
    // Outside a business, with no farm to go by, it can't be written.
    await expect(Tally.create({ key: "nowhere", n: 1 })).rejects.toThrow(/businessId/);
  });

  it("fills it in when an upsert makes the record, and leaves an existing one alone", async () => {
    await Tally.findOneAndUpdate({ farmId, key: "batch" }, { $inc: { n: 1 } }, { upsert: true });
    await Tally.updateOne({ farmId: String(farmId), key: "egg" }, { $inc: { n: 1 } }, { upsert: true });
    const made = await Tally.find({ farmId }).lean();
    expect(made.map((t) => String(t.businessId))).toEqual([String(businessId), String(businessId)]);

    // Not an upsert: nothing added.
    await Tally.updateOne({ farmId, key: "batch" }, { $inc: { n: 1 } });
    expect((await Tally.findOne({ farmId, key: "batch" }).lean())?.n).toBe(2);
    // Inside a business, the filter carries it.
    await mine(() => Tally.updateOne({ key: "inside" }, { n: 1 }, { upsert: true }));
    expect((await Tally.findOne({ businessId, key: "inside" }).lean())?.businessId).toEqual(businessId);
  });

  it("keeps a business the writer gave, and fills it in on replace", async () => {
    const given = other.businessId;
    await Tally.findOneAndUpdate(
      { farmId: other.farmId, key: "given" },
      { $set: { businessId: given } },
      { upsert: true },
    );
    expect((await Tally.findOne({ businessId: given, key: "given" }).lean())?.businessId).toEqual(given);
    await Tally.updateOne(
      { farmId: other.farmId, key: "on-insert" },
      { $setOnInsert: { businessId: given } },
      { upsert: true },
    );
    expect((await Tally.findOne({ businessId: given, key: "on-insert" }).lean())?.businessId).toEqual(given);

    const tally = await Tally.create({ farmId, key: "r", n: 1 });
    await Tally.replaceOne({ _id: tally._id, farmId }, { farmId, key: "r", n: 5 });
    expect(await Tally.findOne({ _id: tally._id, farmId }).lean()).toMatchObject({ n: 5, businessId });
    // A replacement naming another business matches nothing: the record stays where it was.
    await Tally.findOneAndReplace({ _id: tally._id, farmId }, { farmId, key: "r", n: 6, businessId: given });
    expect(await Tally.findOne({ _id: tally._id, farmId }).lean()).toMatchObject({ n: 5, businessId });
    // One for a farm with no business is left as it is.
    await Tally.replaceOne({ _id: tally._id, farmId }, { farmId: oid(), key: "r", n: 7 });
    expect(await Tally.findOne({ _id: tally._id }).setOptions(ALL_BUSINESSES).lean()).toMatchObject({ n: 7 });
  });

  it("never lets a record move to another business, but fills in one that has none", async () => {
    const tray = await Tray.create({ name: "A", eggs: 1, farmId });
    tray.businessId = other.businessId;
    await tray.save();
    expect((await Tray.findOne({ _id: tray._id, farmId }).lean())?.businessId).toEqual(businessId);
    await Tray.updateOne({ _id: tray._id, farmId }, { $set: { businessId: other.businessId, eggs: 3 } });
    await Tray.updateOne({ _id: tray._id, farmId }, { businessId: other.businessId });
    expect(await Tray.findOne({ _id: tray._id, farmId }).lean()).toMatchObject({ businessId, eggs: 3 });

    // A record from before businesses gets its business the next time it's saved.
    await Tray.collection.updateOne({ _id: tray._id }, { $set: { businessId: null } });
    const old = (await Tray.findOne({ _id: tray._id, farmId }))!;
    old.eggs = 2;
    await old.save();
    expect((await Tray.findOne({ _id: tray._id, farmId }).lean())?.businessId).toEqual(businessId);
  });
});

describe("tenantGuard: outside a business", () => {
  it("refuses a query that doesn't say whose records it wants", async () => {
    await expect(Tray.find()).rejects.toThrow(
      new TenantError("TestTray.find doesn't say whose records it wants (it filters on nothing)."),
    );
    await expect(Tray.findOne({ name: "Theirs" })).rejects.toThrow(/TestTray.findOne .*filters on name/);
    // Naming a farm or id loosely isn't pinning it.
    await expect(Tray.find({ farmId: { $ne: farmId } })).rejects.toThrow(TenantError);
    await expect(Tray.find({ farmId: { $exists: true } })).rejects.toThrow(TenantError);
    await expect(Tray.find({ _id: { $in: "x" } })).rejects.toThrow(TenantError);
    await expect(Tray.find({ _id: { $eq: "not an id" } })).rejects.toThrow(TenantError);
    await expect(Tray.find({ createdBy: null })).rejects.toThrow(TenantError);
    await expect(Tray.countDocuments({ eggs: 99 })).rejects.toThrow(TenantError);
    await expect(Tray.updateMany({}, { eggs: 0 })).rejects.toThrow(TenantError);
    await expect(Tray.deleteMany({})).rejects.toThrow(TenantError);
    await expect(Tray.distinct("name")).rejects.toThrow(TenantError);
    await expect(Tray.aggregate([{ $group: { _id: null, n: { $sum: 1 } } }])).rejects.toThrow(/TestTray.aggregate/);
    // Nothing was changed by the refused writes.
    expect((await Tray.findOne({ _id: other.trayId, farmId: other.farmId }).lean())?.eggs).toBe(99);
  });

  it("answers a query that names the business, one of its farms, or records by id", async () => {
    const tray = await Tray.create({ name: "Mine", eggs: 1, farmId });
    // A follow-up by id (an invoice's customer): the id came from a record already held to a business.
    expect((await Tray.findById(tray._id).lean())?.name).toBe("Mine");
    expect(await Tray.countDocuments({ _id: { $in: [tray._id] } })).toBe(1);
    expect(await Tray.countDocuments({ _id: { $eq: tray._id }, eggs: 1 })).toBe(1);
    expect(await Tray.countDocuments({ farmId: { $in: [farmId] } })).toBe(1);
    expect(await Tray.countDocuments({ "lines._id": tray._id })).toBe(0);
    // A key Fowlex makes unique to one record pins it too, but only as an exact value.
    expect(await Tray.countDocuments({ reference: "PAY-1" })).toBe(0);
    await expect(Tray.countDocuments({ reference: { $ne: "PAY-1" } })).rejects.toThrow(TenantError);
    await expect(Tray.countDocuments({ reference: "" })).rejects.toThrow(TenantError);
    expect((await Tray.find({ businessId }).lean()).map((t) => t.name)).toEqual(["Mine"]);
    expect((await Tray.find({ farmId }).lean()).map((t) => t.name)).toEqual(["Mine"]);
    const [sum] = await Tray.aggregate<{ n: number }>([
      { $match: { farmId } },
      { $group: { _id: null, n: { $sum: 1 } } },
    ]);
    expect(sum.n).toBe(1);
  });

  it("lets a deliberate lookup across businesses through", async () => {
    expect((await Tray.findById(other.trayId).setOptions(ALL_BUSINESSES).lean())?.name).toBe("Theirs");
    expect(await Tray.aggregate([{ $match: { eggs: 99 } }]).option(ALL_BUSINESSES)).toHaveLength(1);
    expect(await asPlatform(() => Tray.countDocuments())).toBe(1);
    expect(await asPlatform(async () => (await Tray.aggregate([{ $count: "n" }]))[0].n)).toBe(1);
  });
});

describe("tenantGuard: inside a business", () => {
  it("only ever finds the business's own records", async () => {
    await Tray.create({ name: "Mine", eggs: 1, farmId });
    await mine(async () => {
      expect((await Tray.find().lean()).map((t) => t.name)).toEqual(["Mine"]);
      expect(await Tray.findById(other.trayId)).toBeNull();
      expect(await Tray.countDocuments()).toBe(1);
      expect(await Tray.distinct("name")).toEqual(["Mine"]);
      const all = await Tray.aggregate<{ n: number }>([{ $group: { _id: null, n: { $sum: 1 } } }]);
      expect(all[0].n).toBe(1);
      // Filtering by another business's farm finds nothing either.
      expect(await Tray.find({ farmId: other.farmId })).toEqual([]);
      // Writes can't reach theirs.
      await Tray.updateMany({}, { $set: { eggs: 0 } });
      await Tray.deleteMany({ _id: other.trayId });
    });
    expect((await Tray.findOne({ _id: other.trayId, farmId: other.farmId }).lean())?.eggs).toBe(99);
  });

  it("refuses a query that names another business", async () => {
    await mine(async () => {
      await expect(Tray.find({ businessId: other.businessId })).rejects.toThrow(
        "TestTray.find asked for another business's records.",
      );
      await expect(Tray.find({ businessId: { $in: [businessId, other.businessId] } })).rejects.toThrow(TenantError);
      await expect(Tray.find({ businessId: { $ne: businessId } })).rejects.toThrow(TenantError);
      await expect(Tray.find({ businessId: { $in: "not a list" } } as never)).rejects.toThrow(TenantError);
      await expect(Tray.find({ businessId: { $eq: other.businessId } })).rejects.toThrow(TenantError);
      await expect(Tray.find({ businessId: 42 } as never)).rejects.toThrow(TenantError);
      // Naming its own is fine, however it's said.
      await Tray.find({ businessId });
      await Tray.find({ businessId: String(businessId) });
      await Tray.find({ businessId: { $eq: businessId } });
      await Tray.find({ businessId: { $in: [businessId] } });
    });
  });

  it("refuses to write a record into another business", async () => {
    await mine(async () => {
      await expect(Tray.create({ name: "Smuggled", eggs: 1, farmId: other.farmId })).rejects.toThrow(
        "A TestTray can't be written into another business.",
      );
      await expect(Tally.create({ key: "x", n: 1, businessId: other.businessId })).rejects.toThrow(TenantError);
    });
    // Outside a business: a record can't say one business and live on another's farm.
    await expect(Tray.create({ name: "Mixed", eggs: 1, farmId, businessId: other.businessId })).rejects.toThrow(
      "A TestTray's farm belongs to another business.",
    );
    expect(await Tray.countDocuments({ name: { $in: ["Smuggled", "Mixed"] }, businessId: other.businessId })).toBe(0);
  });
});

describe("tenantGuard on farms and businesses", () => {
  it("shows a business its own farms only; a farm can be named outside one", async () => {
    await mine(async () => {
      expect((await FarmModel.find().lean()).map((f) => f.name)).toEqual(["Green Acres"]);
      expect(await FarmModel.findById(other.farmId)).toBeNull();
      expect((await BusinessModel.find().lean()).map((b) => String(b._id))).toEqual([String(businessId)]);
      await expect(BusinessModel.findById(other.businessId)).rejects.toThrow(TenantError);
    });
    expect((await FarmModel.findById(other.farmId).lean())?.name).toBe("Sunrise Poultry");
    await expect(FarmModel.find({ name: "Sunrise Poultry" })).rejects.toThrow(TenantError);
    expect((await BusinessModel.findById(other.businessId).lean())?.name).toBe("Sunrise Poultry");
    await expect(BusinessModel.findOne({ slug: "sunrise-poultry" })).rejects.toThrow(TenantError);
    expect(await BusinessModel.findOne({ slug: "sunrise-poultry" }).setOptions(ALL_BUSINESSES)).not.toBeNull();
  });
});

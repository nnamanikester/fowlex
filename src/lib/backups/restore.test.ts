import mongoose from "mongoose";
import { describe, expect, it } from "vitest";

import { NOT_RESTORED, RESTORED, reportText, restoreBusiness } from "./restore";
import { createCustomer } from "@/lib/customers/service";
import { DELETED_COLLECTIONS, deleteBusinessData } from "@/lib/billing/retention";
import { CounterModel } from "@/models/counter";
import { CustomerModel } from "@/models/customer";
import { UserModel } from "@/models/user";
import { actor, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

/** Copies every collection of the live database into `name`: a restored snapshot, as Atlas makes. */
async function snapshot(name: string) {
  const live = mongoose.connection.db!;
  const copy = mongoose.connection.getClient().db(name);
  await copy.dropDatabase();
  for (const c of await live.collections()) {
    const docs = await c.find({}).toArray();
    if (docs.length) await copy.collection(c.collectionName).insertMany(docs);
  }
  return copy;
}
/** One business's records in a database, collection by collection, for comparing. */
async function recordsOf(db: mongoose.mongo.Db, businessId: string) {
  const id = new mongoose.Types.ObjectId(businessId);
  const out: Record<string, unknown[]> = {};
  for (const name of RESTORED) {
    const docs = await db.collection(name).find({ businessId: id }).sort({ _id: 1 }).toArray();
    if (docs.length) out[name] = docs;
  }
  return JSON.parse(JSON.stringify(out));
}

async function businessWithRecords(name: string, email: string) {
  const owner = actor({ role: "owner", name, email });
  await seatMember(owner, { password: "a-password-1" });
  await createCustomer(owner, { name: `${name}'s first customer`, type: "restaurant", termsDays: 14 });
  await createCustomer(owner, { name: `${name}'s second customer`, type: "retailer", termsDays: 7 });
  await CounterModel.updateOne(
    { businessId: owner.businessId, key: "invoice:2026" },
    { $set: { seq: 12 } },
    { upsert: true },
  );
  return owner;
}

describe("the restore drill", () => {
  it("brings back a deleted business's records as they were, from a restored copy, without touching another business", async () => {
    const ada = await businessWithRecords("Ada", "ada@farm.ng");
    const bola = await businessWithRecords("Bola", "bola@farm.ng");
    const copy = await snapshot("fowlex-restored");
    const before = await recordsOf(copy, ada.businessId);
    expect(Object.keys(before)).toEqual(expect.arrayContaining(["customers", "farms", "users"]));

    // After the copy: Ada's business is deleted; Bola carries on and adds a customer.
    await deleteBusinessData(ada.businessId);
    await createCustomer(bola, { name: "Bola's new customer", type: "hotel", termsDays: 0 });
    const bolaNow = await recordsOf(mongoose.connection.db!, bola.businessId);
    expect(await CustomerModel.countDocuments({ businessId: ada.businessId })).toBe(0);

    // A dry run says what it would put back and changes nothing.
    const dry = await restoreBusiness({ source: copy, target: mongoose.connection.db!, businessId: ada.businessId });
    expect(dry.business).toBe("restored");
    expect(dry.lines.find((l) => l.collection === "customers")).toMatchObject({ then: 2, now: 0, restored: 2 });
    expect(reportText(dry)).toContain("Dry run: nothing changed.");
    expect(await CustomerModel.countDocuments({ businessId: ada.businessId })).toBe(0);

    const done = await restoreBusiness({
      source: copy,
      target: mongoose.connection.db!,
      businessId: ada.businessId,
      dryRun: false,
    });
    expect(reportText(done)).toContain("Restored.");
    // Every record exactly as it was, the business open again, and Bola's untouched.
    expect(await recordsOf(mongoose.connection.db!, ada.businessId)).toEqual(before);
    const business = await mongoose.connection
      .db!.collection("businesses")
      .findOne({ _id: new mongoose.Types.ObjectId(ada.businessId) });
    expect(business).toMatchObject({ status: "active", deletedAt: null });
    expect(await recordsOf(mongoose.connection.db!, bola.businessId)).toEqual(bolaNow);
    expect(await UserModel.countDocuments({ businessId: ada.businessId })).toBe(1);

    // Running it again changes nothing more.
    const again = await restoreBusiness({
      source: copy,
      target: mongoose.connection.db!,
      businessId: ada.businessId,
      dryRun: false,
    });
    expect(again.lines.every((l) => l.restored === 0)).toBe(true);
  });

  it("keeps what was made since unless told to be exact, keeps a live business's own record, and never lowers a number", async () => {
    const ada = await businessWithRecords("Ada", "ada@farm.ng");
    const copy = await snapshot("fowlex-restored");
    await CustomerModel.updateOne({ businessId: ada.businessId, name: "Ada's first customer" }, { name: "Renamed" });
    await createCustomer(ada, { name: "Made since", type: "hotel", termsDays: 0 });
    await CounterModel.updateOne({ businessId: ada.businessId, key: "invoice:2026" }, { $set: { seq: 30 } });

    const kept = await restoreBusiness({
      source: copy,
      target: mongoose.connection.db!,
      businessId: ada.businessId,
      dryRun: false,
    });
    expect(kept.business).toBe("kept");
    expect(kept.lines.find((l) => l.collection === "customers")).toMatchObject({ restored: 1, since: 1, removed: 0 });
    expect(await CustomerModel.exists({ businessId: ada.businessId, name: "Ada's first customer" })).toBeTruthy();
    expect(await CustomerModel.exists({ businessId: ada.businessId, name: "Made since" })).toBeTruthy();
    expect((await CounterModel.findOne({ businessId: ada.businessId, key: "invoice:2026" }).lean())!.seq).toBe(30);

    const exact = await restoreBusiness({
      source: copy,
      target: mongoose.connection.db!,
      businessId: ada.businessId,
      dryRun: false,
      exact: true,
    });
    expect(exact.lines.find((l) => l.collection === "customers")).toMatchObject({ removed: 1 });
    expect(await CustomerModel.exists({ businessId: ada.businessId, name: "Made since" })).toBeNull();
  });

  it("adds back a missing sign-in account, and refuses a business the copy doesn't have or a bad id", async () => {
    const ada = await businessWithRecords("Ada", "ada@farm.ng");
    const copy = await snapshot("fowlex-restored");
    await mongoose.connection.db!.collection("accounts").deleteMany({});
    const done = await restoreBusiness({
      source: copy,
      target: mongoose.connection.db!,
      businessId: ada.businessId,
      dryRun: false,
    });
    expect(done.accounts).toBe(1);
    expect(await mongoose.connection.db!.collection("accounts").countDocuments()).toBe(1);
    await expect(
      restoreBusiness({
        source: copy,
        target: mongoose.connection.db!,
        businessId: String(new mongoose.Types.ObjectId()),
      }),
    ).rejects.toThrow("The copy has no business");
    await expect(
      restoreBusiness({ source: copy, target: mongoose.connection.db!, businessId: "nope" }),
    ).rejects.toThrow();
  });

  it("covers every collection a business's data lives in: restored, or not with a reason", () => {
    const covered = new Set<string>([...RESTORED, ...Object.keys(NOT_RESTORED)]);
    expect(DELETED_COLLECTIONS.filter((c) => !covered.has(c))).toEqual([]);
  });
});

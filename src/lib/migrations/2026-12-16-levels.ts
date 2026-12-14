import mongoose, { type Types } from "mongoose";

import type { Migration } from "./runner";

type Row = { _id: Types.ObjectId; businessId?: Types.ObjectId | null; farmId?: Types.ObjectId | null };

/** The collections whose records moved from a farm to the business, fixed as of this migration. */
export const BUSINESS_COLLECTIONS = [
  "settings",
  "customers",
  "suppliers",
  "contracts",
  "contracttemplates",
  "contractchanges",
  "invoices",
  "payments",
  "collections",
  "payouts",
  "employees",
  "payrollruns",
  "advances",
  "expensecategories",
  "scenarios",
  "forecastsnapshots",
  "paystackaccounts",
  "balanceentries",
  "checkedrecords",
  "salesorders",
  "counters",
] as const;

/**
 * Customers, invoices, staff, settings and the like used to be one farm's; now they're the
 * business's, shared by its farms. Takes `farmId` off them (after making sure each has its
 * business), merges the counters of a business's farms (the highest number wins, so no number is
 * ever given twice), and drops the indexes that were built on the farm: the deploy's index step
 * builds the business ones next.
 *
 * A business with more than one Settings is stopped, not guessed at: which one to keep is a
 * person's call. No business has more than one farm yet, so none does.
 */
export const levelsMigration: Migration = {
  id: "2026-12-16-levels",
  description: "Move business-wide records (customers, invoices, staff, settings…) off their farm",
  async up({ dryRun, log }) {
    const db = mongoose.connection;
    const farms = new Map(
      (
        await db
          .collection<Row>("farms")
          .find({}, { projection: { businessId: 1 } })
          .toArray()
      ).map((f) => [String(f._id), f.businessId ?? null]),
    );
    const moved: Record<string, number> = {};
    let countersMerged = 0;

    // A business with two settings can't be merged by a script.
    const settings = await db
      .collection<Row>("settings")
      .find({}, { projection: { businessId: 1, farmId: 1 } })
      .toArray();
    const seen = new Set<string>();
    for (const s of settings) {
      const business = String(s.businessId ?? farms.get(String(s.farmId)) ?? "");
      if (seen.has(business))
        throw new Error(`The business ${business} has more than one Settings: merge them by hand.`);
      seen.add(business);
    }

    for (const name of BUSINESS_COLLECTIONS) {
      const collection = db.collection<Row>(name);
      const old = await collection
        .find({ farmId: { $exists: true } }, { projection: { businessId: 1, farmId: 1 } })
        .toArray();
      if (!old.length) continue;
      moved[name] = old.length;
      if (dryRun) continue;
      // Indexes on the farm would refuse records that no longer have one.
      for (const index of await collection.indexes())
        if (index.name !== "_id_" && Object.keys(index.key).includes("farmId")) await collection.dropIndex(index.name!);
      for (const row of old.filter((r) => !r.businessId)) {
        const businessId = farms.get(String(row.farmId));
        if (!businessId) throw new Error(`${name} ${row._id} is on a farm with no business.`);
        await collection.updateOne({ _id: row._id }, { $set: { businessId } });
      }
      await collection.updateMany({ farmId: { $exists: true } }, { $unset: { farmId: "" } });
    }

    // Two farms' counters for one name become one: the highest, so the next number is new.
    const counters = await db.collection<Row & { key: string; seq: number }>("counters").find({}).toArray();
    const groups = new Map<string, typeof counters>();
    for (const c of counters) {
      const key = `${String(c.businessId)}|${c.key}`;
      groups.set(key, [...(groups.get(key) ?? []), c]);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      countersMerged += group.length - 1;
      if (dryRun) continue;
      const [keep, ...rest] = group.sort((a, b) => b.seq - a.seq);
      await db.collection("counters").deleteMany({ _id: { $in: rest.map((r) => r._id) } });
      log(`Merged ${group.length} counters "${keep.key}" at ${keep.seq}`);
    }

    log(
      `${dryRun ? "Would move" : "Moved"} ${Object.values(moved).reduce((a, b) => a + b, 0)} records to their business.`,
    );
    return { moved, countersMerged };
  },
};

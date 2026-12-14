import mongoose, { type Types } from "mongoose";

import { BUSINESS_COLLECTIONS } from "./2026-12-16-levels";
import type { Migration } from "./runner";

type Row = { _id: Types.ObjectId; businessId?: Types.ObjectId | null; farmId?: Types.ObjectId | null };

/** Where a customer is named, so a duplicate walk-in's records move to the one that stays. */
const CUSTOMER_REFERENCES = ["salesorders", "invoices", "payments", "collections", "contracts", "contractchanges"];

/**
 * Finishes the levels migration where older code kept running after it (a database whose
 * migration ran before its deploy did: dev, from a pull request's preview). That code, looking
 * by farm, found nothing and wrote records the old way:
 *
 * - a second Settings, with the defaults: the oldest (the real one) stays, keeping the higher
 *   invoice number, and the others go;
 * - a second walk-in customer: the oldest stays, the others' records move to it, and they go;
 * - records with a farm again, and indexes built on the farm: taken off, as the levels migration does.
 *
 * Changes nothing on a database where the levels migration ran with its own code.
 */
export const levelsRepairMigration: Migration = {
  id: "2026-12-17-levels-repair",
  description: "Undo records older code wrote the old way after the levels migration",
  async up({ dryRun, log }) {
    const db = mongoose.connection;
    let settingsRemoved = 0;
    let walkInsMerged = 0;
    const unfarmed: Record<string, number> = {};

    // One Settings per business: the first.
    const settings = await db
      .collection<Row & { nextInvoiceNumber?: number }>("settings")
      .find({}, { projection: { businessId: 1, nextInvoiceNumber: 1 } })
      .sort({ _id: 1 })
      .toArray();
    for (const group of groupBy(settings, (s) => String(s.businessId))) {
      const [keep, ...extra] = group;
      if (!extra.length) continue;
      settingsRemoved += extra.length;
      log(
        `${dryRun ? "Would remove" : "Removing"} ${extra.length} extra Settings of business ${String(keep.businessId)}`,
      );
      if (dryRun) continue;
      const highest = Math.max(...group.map((s) => s.nextInvoiceNumber ?? 1));
      await db.collection("settings").updateOne({ _id: keep._id }, { $set: { nextInvoiceNumber: highest } });
      await db.collection("settings").deleteMany({ _id: { $in: extra.map((s) => s._id) } });
    }

    // One walk-in customer per business: the first.
    const walkIns = await db
      .collection<Row>("customers")
      .find({ walkIn: true }, { projection: { businessId: 1 } })
      .sort({ _id: 1 })
      .toArray();
    for (const group of groupBy(walkIns, (c) => String(c.businessId))) {
      const [keep, ...extra] = group;
      if (!extra.length) continue;
      walkInsMerged += extra.length;
      log(
        `${dryRun ? "Would merge" : "Merging"} ${extra.length} extra walk-in customers of business ${String(keep.businessId)}`,
      );
      if (dryRun) continue;
      const ids = extra.map((c) => c._id);
      for (const name of CUSTOMER_REFERENCES)
        await db.collection(name).updateMany({ customerId: { $in: ids } }, { $set: { customerId: keep._id } });
      await db.collection("customers").deleteMany({ _id: { $in: ids } });
    }

    // Anything with a farm again, and any index on the farm, goes as in the levels migration.
    for (const name of BUSINESS_COLLECTIONS) {
      const collection = db.collection(name);
      const count = await collection.countDocuments({ farmId: { $exists: true } });
      if (count) unfarmed[name] = count;
      if (dryRun) continue;
      const indexes = await collection.indexes().catch(() => []);
      for (const index of indexes)
        if (index.name !== "_id_" && Object.keys(index.key).includes("farmId")) await collection.dropIndex(index.name!);
      if (count) await collection.updateMany({ farmId: { $exists: true } }, { $unset: { farmId: "" } });
    }

    return { settingsRemoved, walkInsMerged, unfarmed };
  },
};

function groupBy<T>(rows: T[], key: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) groups.set(key(row), [...(groups.get(key(row)) ?? []), row]);
  return [...groups.values()];
}

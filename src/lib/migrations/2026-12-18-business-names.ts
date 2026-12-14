import mongoose, { type Types } from "mongoose";

import type { Migration } from "./runner";

/** The name every business's settings started with before a business's own name was used. */
export const OLD_DEFAULT_NAME = "Fowlex Farms";

type Row = { _id: Types.ObjectId; businessId?: Types.ObjectId | null; businessName?: string };

/**
 * Settings used to start with "Fowlex Farms" as the business name, so a business that never
 * changed it showed Fowlex Farms on its invoices. Takes that name off every business that isn't
 * called Fowlex Farms itself, so it goes by its own name (Business.name) until it sets one.
 *
 * Order links need nothing: settings have had a unique index on the link since it was made, so no
 * two businesses share one.
 */
export const businessNamesMigration: Migration = {
  id: "2026-12-18-business-names",
  description: 'Take the old "Fowlex Farms" default off businesses with another name',
  async up({ dryRun, log }) {
    const db = mongoose.connection;
    const rows = await db
      .collection<Row>("settings")
      .find({ businessName: OLD_DEFAULT_NAME }, { projection: { businessId: 1 } })
      .toArray();
    const names = new Map(
      (
        await db
          .collection<{ _id: Types.ObjectId; name: string }>("businesses")
          .find({ _id: { $in: rows.map((r) => r.businessId).filter((id): id is Types.ObjectId => !!id) } })
          .project<{ _id: Types.ObjectId; name: string }>({ name: 1 })
          .toArray()
      ).map((b) => [String(b._id), b.name]),
    );
    const cleared = rows.filter(
      (r) => r.businessId && names.has(String(r.businessId)) && names.get(String(r.businessId)) !== OLD_DEFAULT_NAME,
    );
    for (const r of cleared)
      log(`${dryRun ? "Would name" : "Naming"} business ${String(r.businessId)} "${names.get(String(r.businessId))}"`);
    if (!dryRun && cleared.length)
      await db
        .collection("settings")
        // Only while it still has the old default: a name set meanwhile stays.
        .updateMany(
          { _id: { $in: cleared.map((r) => r._id) }, businessName: OLD_DEFAULT_NAME },
          { $set: { businessName: "" } },
        );
    return { cleared: cleared.length };
  },
};

import { refreshHealth } from "@/lib/admin/businesses";
import { BusinessModel } from "@/models/business";

import type { Migration } from "./runner";

/**
 * Every business's health (Business.health: its last charge, whether its use is falling) for the
 * console's Businesses list, which filters and counts its views in the database (7.12). Only
 * businesses without it are worked out, so running it again changes nothing; the daily billing
 * job keeps it current from then on.
 */
export const businessHealthMigration: Migration = {
  id: "2027-01-01-business-health",
  description: "Work out each business's health for the console's Businesses list",
  async up({ dryRun, log }) {
    const missing = (await BusinessModel.collection.find({ health: null }, { projection: { _id: 1 } }).toArray()).map(
      (b) => b._id,
    );
    if (!dryRun && missing.length) await refreshHealth(missing);
    log(`${missing.length} businesses ${dryRun ? "would have" : "now have"} their health worked out`);
    return { businesses: missing.length };
  },
};

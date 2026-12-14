import mongoose from "mongoose";

import type { Migration } from "./runner";

/** The index that kept one forecast snapshot a business a month, before farms had their own. */
const OLD_INDEX = { businessId: 1, month: 1 };

/**
 * Forecast snapshots used to be the whole business's only. Now each farm of a business with more
 * than one has its own too, so a snapshot says whose it is: those from before are the whole
 * business's (farmId null), and the index that allowed one a business a month goes (the index step
 * then makes one a business, farm and month).
 */
export const farmForecastsMigration: Migration = {
  id: "2026-12-20-farm-forecasts",
  description: "Mark older forecast snapshots as the whole business's, and let each farm keep its own",
  async up({ dryRun, log }) {
    const snapshots = mongoose.connection.collection("forecastsnapshots");
    const unmarked = await snapshots.countDocuments({ farmId: { $exists: false } });
    const indexes = await snapshots.indexes().catch(() => []);
    const old = indexes.filter((i) => JSON.stringify(i.key) === JSON.stringify(OLD_INDEX));
    log(`${dryRun ? "Would mark" : "Marking"} ${unmarked} forecast snapshots as the whole business's`);
    for (const index of old) log(`${dryRun ? "Would drop" : "Dropping"} index ${index.name}`);
    if (!dryRun) {
      if (unmarked) await snapshots.updateMany({ farmId: { $exists: false } }, { $set: { farmId: null } });
      for (const index of old) await snapshots.dropIndex(index.name!);
    }
    return { marked: unmarked, indexesDropped: old.length };
  },
};

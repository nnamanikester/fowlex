import mongoose from "mongoose";

import type { Migration } from "./runner";

/**
 * Phase 20: the daily log is the farm's, and never asks about an item batch by batch. "Logged every
 * day" goes: every item the farm logged every day (`logDaily`) is counted again, its use said on the
 * farm's day ("A bag finished") and put right by the store count. Running it again changes nothing.
 */
export const countedAgainMigration: Migration = {
  id: "2027-01-26-counted-again",
  description: "Count every stock item that was logged every day",
  async up({ dryRun, log }) {
    const items = mongoose.connection.collection("inventoryitems");
    const logged = { logDaily: true };
    const count = await items.countDocuments(logged);
    if (!dryRun) await items.updateMany(logged, { $set: { logDaily: false } });
    log(`${dryRun ? "Would count" : "Counted"} ${count} stock items that were logged every day`);
    return { items: count };
  },
};

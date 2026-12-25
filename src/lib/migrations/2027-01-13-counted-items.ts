import mongoose from "mongoose";

import { COUNTED_CATEGORIES } from "@/lib/inventory/rules";

import type { Migration } from "./runner";

/**
 * Phase 14: feed, litter, fuel, disinfectant, packaging and other things are counted (what's left)
 * and their use shared across batches; drugs and vaccines are given through a batch's health
 * record. Every item takes its kind's rule (`logDaily`), except that a counted item a daily log has
 * already taken from keeps being logged every day, so a farm logging feed carries on until it
 * switches. Only items without `logDaily` are set, so running it again changes nothing.
 */
export const countedItemsMigration: Migration = {
  id: "2027-01-13-counted-items",
  description: "Set each stock item to counted or logged every day, by its kind and whether logs use it",
  async up({ dryRun, log }) {
    const items = mongoose.connection.collection("inventoryitems");
    const unset = { logDaily: { $exists: false } };
    // Counted items a daily log took from (and still does: the log's movement isn't deleted).
    const used = await mongoose.connection
      .collection("stockmovements")
      .distinct("itemId", { "source.kind": "daily-log", deletedAt: null });
    const logged = { ...unset, category: { $in: COUNTED_CATEGORIES }, _id: { $in: used } };
    const keep = await items.countDocuments(logged);
    const all = await items.countDocuments(unset);
    if (!dryRun) {
      await items.updateMany(logged, { $set: { logDaily: true } });
      await items.updateMany(unset, { $set: { logDaily: false } });
    }
    log(
      `${dryRun ? "Would set" : "Set"} ${all} stock items: ${keep} logged every day (logs use them), ${all - keep} by their kind`,
    );
    return { items: all, loggedDaily: keep };
  },
};

import { PlatformSettingsModel } from "@/models/platform-settings";

import type { Migration } from "./runner";

/**
 * Fowlex-wide feature switches (Settings → Features, src/lib/plans/switches.ts): a switch that's
 * missing is on. The market had its own on/off on the old Settings page, which was off for every
 * business and never saved anywhere (it was fixed in the page's code), so there's no old field to
 * remove: this writes that value across as `featureSwitches.market: { on: false }`, so the market
 * doesn't come on when the old placeholder goes.
 *
 * Only a market switch that was never saved is written (making the settings when there are none),
 * so running it again, or after staff switched it in the console, changes nothing.
 */
export const featureSwitchesMigration: Migration = {
  id: "2026-12-31-feature-switches",
  description: "Keep the market off as a Fowlex-wide feature switch",
  async up({ dryRun, log }) {
    const saved = await PlatformSettingsModel.collection.findOne(
      { key: "platform" },
      { projection: { "featureSwitches.market": 1 } },
    );
    const missing = !saved?.featureSwitches?.market;
    if (missing && !dryRun)
      await PlatformSettingsModel.updateOne(
        { key: "platform", "featureSwitches.market": { $exists: false } },
        { $set: { "featureSwitches.market": { on: false } } },
        { upsert: !saved },
      );
    log(missing ? `${dryRun ? "Would switch" : "Switched"} the market off` : "The market's switch is already saved");
    return { market: missing ? "off" : "kept" };
  },
};

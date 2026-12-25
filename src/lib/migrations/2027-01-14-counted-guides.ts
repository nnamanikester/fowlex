import { HelpArticleModel } from "@/models/help-article";
import { SEED_GUIDES } from "@/lib/help/seed-guides";

import type { Migration } from "./runner";

const SLUGS = ["log-the-day", "detailed-daily-log", "vaccines-and-medicine"];

/**
 * Feed, litter and fuel are counted in the store, not logged, unless a farm logs one every day; drugs
 * and vaccines always go on a batch's health record (Phase 14.1). The daily log and health guides say
 * so. Only a guide Fowlex's staff never edited (no `updatedBy`) is refreshed; one they changed is
 * theirs and left as it is.
 */
export const countedGuidesMigration: Migration = {
  id: "2027-01-14-counted-guides",
  description: "Refresh the daily log and health guides for counted stock, unless staff edited them",
  async up({ dryRun, log }) {
    let refreshed = 0;
    for (const slug of SLUGS) {
      const guide = SEED_GUIDES.find((g) => g.slug === slug)!;
      const filter = {
        slug,
        updatedBy: null,
        $or: [{ title: { $ne: guide.title } }, { summary: { $ne: guide.summary } }, { body: { $ne: guide.body } }],
      };
      if (dryRun) refreshed += await HelpArticleModel.countDocuments(filter);
      else
        refreshed += (
          await HelpArticleModel.updateOne(filter, {
            $set: { title: guide.title, summary: guide.summary, body: guide.body },
          })
        ).modifiedCount;
    }
    log(`${dryRun ? "Would refresh" : "Refreshed"} ${refreshed} daily log and health guides`);
    return { refreshed };
  },
};

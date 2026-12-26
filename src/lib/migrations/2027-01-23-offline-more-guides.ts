import { HelpArticleModel } from "@/models/help-article";
import { SEED_GUIDES } from "@/lib/help/seed-guides";

import type { Migration } from "./runner";

const SLUGS = ["feed-and-stock", "book-a-batch", "run-payroll"];

/**
 * An item, a house or a person added with no signal is kept on the phone with what uses it (19.4b):
 * the store, batch and payroll guides say so. Only a guide Fowlex's staff never edited (no
 * `updatedBy`) is refreshed.
 */
export const offlineMoreGuidesMigration: Migration = {
  id: "2027-01-23-offline-more-guides",
  description:
    "Refresh the store, batch and payroll guides for adding items, houses and people offline, unless staff edited them",
  async up({ dryRun, log }) {
    let refreshed = 0;
    for (const slug of SLUGS) {
      const guide = SEED_GUIDES.find((g) => g.slug === slug)!;
      const filter = {
        slug,
        updatedBy: null,
        $or: [
          { title: { $ne: guide.title } },
          { summary: { $ne: guide.summary } },
          { body: { $ne: guide.body } },
          { keywords: { $ne: guide.keywords } },
        ],
      };
      if (dryRun) refreshed += await HelpArticleModel.countDocuments(filter);
      else
        refreshed += (
          await HelpArticleModel.updateOne(filter, {
            $set: { title: guide.title, summary: guide.summary, body: guide.body, keywords: guide.keywords },
          })
        ).modifiedCount;
    }
    log(`${dryRun ? "Would refresh" : "Refreshed"} ${refreshed} guides`);
    return { refreshed };
  },
};

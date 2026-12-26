import { HelpArticleModel } from "@/models/help-article";
import { SEED_GUIDES } from "@/lib/help/seed-guides";

import type { Migration } from "./runner";

const SLUGS = ["feed-and-stock", "count-the-store"];

/**
 * Adding an item, counting, using, moving stock and buying equipment ask one question a screen now
 * (Phase 15.6): the stock and store count guides say so, with a new screenshot, and list the
 * store's sheets so their "How this works" opens them. Only a guide Fowlex's staff never edited (no
 * `updatedBy`) is refreshed; one they changed is theirs and left as it is.
 */
export const storeGuidesMigration: Migration = {
  id: "2027-01-12-store-guides",
  description: "Refresh the stock and store count guides for the store flows, unless staff edited them",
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
          { pages: { $ne: guide.pages } },
        ],
      };
      if (dryRun) refreshed += await HelpArticleModel.countDocuments(filter);
      else
        refreshed += (
          await HelpArticleModel.updateOne(filter, {
            $set: { title: guide.title, summary: guide.summary, body: guide.body, pages: guide.pages },
          })
        ).modifiedCount;
    }
    log(`${dryRun ? "Would refresh" : "Refreshed"} ${refreshed} store guides`);
    return { refreshed };
  },
};

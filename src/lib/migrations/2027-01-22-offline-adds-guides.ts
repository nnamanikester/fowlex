import { HelpArticleModel } from "@/models/help-article";
import { SEED_GUIDES } from "@/lib/help/seed-guides";

import type { Migration } from "./runner";

const SLUGS = ["customers-and-contracts", "suppliers"];

/**
 * A customer or supplier added with no signal is kept on the phone with what uses it (19.4):
 * the customer and supplier guides say so. Only a guide Fowlex's staff never edited (no
 * `updatedBy`) is refreshed.
 */
export const offlineAddsGuidesMigration: Migration = {
  id: "2027-01-22-offline-adds-guides",
  description: "Refresh the customer and supplier guides for adding them offline, unless staff edited them",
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

import { HelpArticleModel } from "@/models/help-article";
import { SEED_GUIDES } from "@/lib/help/seed-guides";

import type { Migration } from "./runner";

const SLUGS = ["follow-a-batch"];

/**
 * A batch's feed comes from the counts, with "about" since the last one (Phase 14.4): the batch
 * guide says so. Only a guide Fowlex's staff never edited (no `updatedBy`) is refreshed.
 */
export const batchFeedGuidesMigration: Migration = {
  id: "2027-01-17-batch-feed-guides",
  description: "Refresh the batch guide for feed from the counts, unless staff edited it",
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
    log(`${dryRun ? "Would refresh" : "Refreshed"} ${refreshed} batch guides`);
    return { refreshed };
  },
};

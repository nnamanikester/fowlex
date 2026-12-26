import { HelpArticleModel } from "@/models/help-article";
import { SEED_GUIDES } from "@/lib/help/seed-guides";

import type { Migration } from "./runner";

const SLUGS = ["count-the-store", "feed-and-stock"];

/**
 * The count is one screen of what's left, in bags, and what was used comes off by itself (Phase
 * 14.2): the store count and stock guides say so. Only a guide Fowlex's staff never edited (no
 * `updatedBy`) is refreshed; one they changed is theirs and left as it is.
 */
export const countGuidesMigration: Migration = {
  id: "2027-01-15-count-guides",
  description: "Refresh the store count and stock guides for counting what's left, unless staff edited them",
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
    log(`${dryRun ? "Would refresh" : "Refreshed"} ${refreshed} store count and stock guides`);
    return { refreshed };
  },
};

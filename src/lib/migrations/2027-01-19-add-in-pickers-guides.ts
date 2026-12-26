import { HelpArticleModel } from "@/models/help-article";
import { SEED_GUIDES } from "@/lib/help/seed-guides";

import type { Migration } from "./runner";

const SLUGS = ["sell-now", "take-orders", "customers-and-contracts", "suppliers"];

/**
 * A customer or a supplier who isn't saved yet is added from the question that picks them (19.1):
 * the selling, contract and supplier guides say so. Only a guide Fowlex's staff never edited (no
 * `updatedBy`) is refreshed.
 */
export const addInPickersGuidesMigration: Migration = {
  id: "2027-01-19-add-in-pickers-guides",
  description: "Refresh the selling, contract and supplier guides for adding from a pick, unless staff edited them",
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

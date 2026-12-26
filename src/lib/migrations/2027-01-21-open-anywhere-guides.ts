import { HelpArticleModel } from "@/models/help-article";
import { SEED_GUIDES } from "@/lib/help/seed-guides";

import type { Migration } from "./runner";

const SLUGS = ["today-at-a-glance", "send-an-invoice", "record-an-expense", "customers-and-contracts"];

/**
 * Recording an expense, writing an invoice or a contract opens where you are (19.3):
 * the Today, invoice, expense and contract guides say so. Only a guide Fowlex's staff never edited (no
 * `updatedBy`) is refreshed.
 */
export const openAnywhereGuidesMigration: Migration = {
  id: "2027-01-21-open-anywhere-guides",
  description:
    "Refresh the Today, invoice, expense and contract guides for flows opened from anywhere, unless staff edited them",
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

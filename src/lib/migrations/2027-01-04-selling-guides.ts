import { HelpArticleModel } from "@/models/help-article";
import { SEED_GUIDES } from "@/lib/help/seed-guides";

import type { Migration } from "./runner";

const SLUGS = ["sell-now", "take-orders", "send-an-invoice"];

/**
 * Sell now, a new order and recording a payment ask one question a screen now (Phase 15.3): their
 * guides say so, with the new screenshots, and the invoice guide opens from Record a payment's
 * "How this works". Only a guide Fowlex's staff never edited (no `updatedBy`) is refreshed; one
 * they changed is theirs and left as it is.
 */
export const sellingGuidesMigration: Migration = {
  id: "2027-01-04-selling-guides",
  description: "Refresh the Sell now, order and invoice guides for the selling flows, unless staff edited them",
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
    log(`${dryRun ? "Would refresh" : "Refreshed"} ${refreshed} selling guides`);
    return { refreshed };
  },
};

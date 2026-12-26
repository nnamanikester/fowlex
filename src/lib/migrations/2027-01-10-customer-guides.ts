import { HelpArticleModel } from "@/models/help-article";
import { SEED_GUIDES } from "@/lib/help/seed-guides";

import type { Migration } from "./runner";

const SLUGS = ["customers-and-contracts", "suppliers", "send-an-invoice"];

/**
 * Adding a customer or a supplier, writing a contract and billing a customer ask one question a
 * screen now (Phase 15.8): their guides say so, the invoice guide with its new screenshot, and the
 * guides open from those sheets' "How this works". Runs after `2027-01-04-selling-guides`, so the
 * invoice guide ends as the seeds have it. Only a guide Fowlex's staff never edited (no
 * `updatedBy`) is refreshed; one they changed is theirs and left as it is.
 */
export const customerGuidesMigration: Migration = {
  id: "2027-01-10-customer-guides",
  description: "Refresh the customer, supplier, contract and invoice guides for their flows, unless staff edited them",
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
    log(`${dryRun ? "Would refresh" : "Refreshed"} ${refreshed} customer and invoice guides`);
    return { refreshed };
  },
};

import { HelpArticleModel } from "@/models/help-article";
import { SEED_GUIDES } from "@/lib/help/seed-guides";

import type { Migration } from "./runner";

const SLUGS = ["book-a-batch", "follow-a-batch", "hatchery"];

/**
 * Booking chicks, chicks going in, picking them up, closing a batch and the hatchery's work are
 * guided flows now (Phase 15.5): their guides say so, and list the flows' screens so each one's
 * "How this works" opens them. Only a guide Fowlex's staff never edited (no `updatedBy`) is
 * refreshed; one they changed is theirs and left as it is.
 */
export const batchGuidesMigration: Migration = {
  id: "2027-01-05-batch-guides",
  description: "Refresh the batch and hatchery guides for the guided flows, unless staff edited them",
  async up({ dryRun, log }) {
    let refreshed = 0;
    for (const slug of SLUGS) {
      const guide = SEED_GUIDES.find((g) => g.slug === slug)!;
      const filter = {
        slug,
        updatedBy: null,
        $or: [{ title: { $ne: guide.title } }, { body: { $ne: guide.body } }, { pages: { $ne: guide.pages } }],
      };
      if (dryRun) refreshed += await HelpArticleModel.countDocuments(filter);
      else
        refreshed += (
          await HelpArticleModel.updateOne(filter, {
            $set: { title: guide.title, summary: guide.summary, body: guide.body, pages: guide.pages },
          })
        ).modifiedCount;
    }
    log(`${dryRun ? "Would refresh" : "Refreshed"} ${refreshed} batch and hatchery guides`);
    return { refreshed };
  },
};

import { HelpArticleModel } from "@/models/help-article";
import { SEED_GUIDES } from "@/lib/help/seed-guides";

import type { Migration } from "./runner";

const SLUGS = ["log-the-day", "detailed-daily-log"];

/**
 * The daily log has one screen now, the simple one, with the full form a link away (no "Use the
 * simple log" switch): its two guides say so. Only a guide Fowlex's staff never edited (no
 * `updatedBy`) is refreshed; one they changed is theirs and left as it is.
 */
export const logGuidesMigration: Migration = {
  id: "2027-01-03-log-guides",
  description: "Refresh the two daily log guides for the one log screen, unless staff edited them",
  async up({ dryRun, log }) {
    let refreshed = 0;
    for (const slug of SLUGS) {
      const guide = SEED_GUIDES.find((g) => g.slug === slug)!;
      const filter = { slug, updatedBy: null, $or: [{ title: { $ne: guide.title } }, { body: { $ne: guide.body } }] };
      if (dryRun) refreshed += await HelpArticleModel.countDocuments(filter);
      else
        refreshed += (
          await HelpArticleModel.updateOne(filter, {
            $set: { title: guide.title, summary: guide.summary, body: guide.body },
          })
        ).modifiedCount;
    }
    log(`${dryRun ? "Would refresh" : "Refreshed"} ${refreshed} daily log guides`);
    return { refreshed };
  },
};

import { HelpArticleModel } from "@/models/help-article";
import { SEED_GUIDES } from "@/lib/help/seed-guides";

import type { Migration } from "./runner";

const SLUGS = ["run-payroll", "people-and-attendance"];

/**
 * Adding someone, an advance and the month's pay are one question a screen now (Phase 15.7): the
 * two payroll guides say so, and list the new sheets they explain. Only a guide Fowlex's staff
 * never edited (no `updatedBy`) is refreshed; one they changed is theirs and left as it is.
 */
export const peopleGuidesMigration: Migration = {
  id: "2027-01-07-people-guides",
  description: "Refresh the payroll and people guides for the guided flows, unless staff edited them",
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
    log(`${dryRun ? "Would refresh" : "Refreshed"} ${refreshed} payroll guides`);
    return { refreshed };
  },
};

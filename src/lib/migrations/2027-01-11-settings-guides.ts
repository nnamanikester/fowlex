import { HelpArticleModel } from "@/models/help-article";
import { SEED_GUIDES } from "@/lib/help/seed-guides";

import type { Migration } from "./runner";

const SLUGS = ["business-settings", "invite-your-team", "online-payments-and-wallet", "hatchery"];

/**
 * Settings, a farm, a house, an invite, a top-up and an incubator ask one question at a time now
 * (Phase 15.9): their guides say so and open from those sheets' "How this works". Runs after the
 * batch guides (`2027-01-05-batch-guides`, which refresh the hatchery guide too), so every guide ends
 * as the seeds have it. Only a guide Fowlex's staff never edited (no `updatedBy`) is refreshed; one
 * they changed is theirs and left as it is.
 */
export const settingsGuidesMigration: Migration = {
  id: "2027-01-11-settings-guides",
  description: "Refresh the settings, team, wallet and hatchery guides for their flows, unless staff edited them",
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
    log(`${dryRun ? "Would refresh" : "Refreshed"} ${refreshed} settings, team, wallet and hatchery guides`);
    return { refreshed };
  },
};

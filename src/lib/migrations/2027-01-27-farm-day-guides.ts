import { HelpArticleModel } from "@/models/help-article";
import { SEED_GUIDES } from "@/lib/help/seed-guides";

import type { Migration } from "./runner";

const SLUGS = [
  "log-the-day",
  "detailed-daily-log",
  "feed-and-stock",
  "count-the-store",
  "today-at-a-glance",
  "vaccines-and-medicine",
];

/**
 * The daily log is the farm's day (Phase 20): one question for the whole farm, then only what
 * happened, and nothing logged every day. The daily log, store, count, Today and health guides say
 * so. Only a guide Fowlex's staff never edited (no `updatedBy`) is refreshed.
 */
export const farmDayGuidesMigration: Migration = {
  id: "2027-01-27-farm-day-guides",
  description:
    "Refresh the daily log, store, count, Today and health guides for the farm's day, unless staff edited them",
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

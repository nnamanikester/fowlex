import { HelpArticleModel } from "@/models/help-article";
import { SEED_GUIDES } from "@/lib/help/seed-guides";

import type { Migration } from "./runner";

/**
 * The help centre's first guides (src/lib/help/seed-guides.ts), published. From then on they're
 * Fowlex's staff's to change in the console: a guide is only added when no guide has its slug, so
 * one staff edited (or deleted and wrote again) is never overwritten, and running it again adds
 * only what's missing.
 */
export const helpGuidesMigration: Migration = {
  id: "2026-12-28-help-guides",
  description: "Seed the help centre's first guides, leaving any that exist as they are",
  async up({ dryRun, log }) {
    const existing = new Set(
      (await HelpArticleModel.find({ slug: { $in: SEED_GUIDES.map((g) => g.slug) } }, { slug: 1 }).lean()).map(
        (a) => a.slug,
      ),
    );
    const missing = SEED_GUIDES.filter((g) => !existing.has(g.slug));
    if (!dryRun && missing.length) {
      const now = new Date();
      await HelpArticleModel.bulkWrite(
        missing.map((g) => ({
          updateOne: {
            filter: { slug: g.slug },
            // Inserted only: a guide made meanwhile with the same slug is left alone.
            update: {
              $setOnInsert: {
                ...g,
                popular: !!g.popular,
                status: "published",
                publishedAt: now,
                helpful: { yes: 0, no: 0 },
                updatedBy: null,
                updatedByName: "",
              },
            },
            upsert: true,
          },
        })),
      );
    }
    log(`${dryRun ? "Would add" : "Added"} ${missing.length} guides; ${existing.size} already there`);
    return { added: missing.length, kept: existing.size };
  },
};

import { HelpArticleModel } from "@/models/help-article";
import { SEED_GUIDES } from "@/lib/help/seed-guides";

import type { Migration } from "./runner";

const SLUG = "today-at-a-glance";

/**
 * The guide to the Today screen (12.3), for databases the first guides were seeded into before it was
 * written: added, published, only when no guide has its slug.
 */
export const todayGuideMigration: Migration = {
  id: "2027-01-02-today-guide",
  description: "Add the help guide for the Today screen, if it isn't there",
  async up({ dryRun, log }) {
    const guide = SEED_GUIDES.find((g) => g.slug === SLUG)!;
    const there = await HelpArticleModel.exists({ slug: SLUG });
    if (!there && !dryRun)
      await HelpArticleModel.updateOne(
        { slug: SLUG },
        {
          $setOnInsert: {
            ...guide,
            popular: !!guide.popular,
            status: "published",
            publishedAt: new Date(),
            helpful: { yes: 0, no: 0 },
            updatedBy: null,
            updatedByName: "",
          },
        },
        { upsert: true },
      );
    log(there ? "Already there" : `${dryRun ? "Would add" : "Added"} the Today guide`);
    return { added: there ? 0 : 1 };
  },
};

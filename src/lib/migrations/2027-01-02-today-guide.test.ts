import { describe, expect, it } from "vitest";

import { todayGuideMigration } from "./2027-01-02-today-guide";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => todayGuideMigration.up({ dryRun, log: () => {} });

describe("migration: the Today guide", () => {
  it("adds it published once, changes nothing on a dry run, and never overwrites staff's edit", async () => {
    expect(await run(true)).toEqual({ added: 1 });
    expect(await HelpArticleModel.countDocuments({ slug: "today-at-a-glance" })).toBe(0);
    expect(await run()).toEqual({ added: 1 });
    const guide = await HelpArticleModel.findOne({ slug: "today-at-a-glance" }).lean();
    expect(guide).toMatchObject({ status: "published", pages: ["/today"], title: "See today at a glance" });
    await HelpArticleModel.updateOne({ slug: "today-at-a-glance" }, { $set: { title: "Your day" } });
    expect(await run()).toEqual({ added: 0 });
    expect((await HelpArticleModel.findOne({ slug: "today-at-a-glance" }).lean())!.title).toBe("Your day");
  });
});

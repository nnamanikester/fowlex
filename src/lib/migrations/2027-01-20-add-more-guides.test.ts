import { describe, expect, it } from "vitest";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { addMoreGuidesMigration } from "./2027-01-20-add-more-guides";
import { MIGRATIONS } from "./index";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => addMoreGuidesMigration.up({ dryRun, log: () => {} });

describe("migration: adding items, houses and people, in the guides", () => {
  it("runs after the guides for adding customers and suppliers", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2027-01-20-add-more-guides")).toBe(ids.indexOf("2027-01-19-add-in-pickers-guides") + 1);
  });

  it("refreshes the guides once, unless staff edited them", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    await HelpArticleModel.updateMany(
      { slug: { $in: ["book-a-batch", "feed-and-stock"] } },
      { $set: { body: "Old words." } },
    );
    await HelpArticleModel.updateOne(
      { slug: "run-payroll" },
      { $set: { body: "Staff's words.", updatedBy: "a".repeat(24) } },
    );
    expect(await run(true)).toEqual({ refreshed: 2 });
    expect(await run()).toEqual({ refreshed: 2 });
    expect((await HelpArticleModel.findOne({ slug: "book-a-batch" }).lean())!.body).toContain("Add a new house");
    expect((await HelpArticleModel.findOne({ slug: "feed-and-stock" }).lean())!.body).toContain("Log it every day");
    expect((await HelpArticleModel.findOne({ slug: "run-payroll" }).lean())!.body).toBe("Staff's words.");
    expect(await run()).toEqual({ refreshed: 0 });
  });
});

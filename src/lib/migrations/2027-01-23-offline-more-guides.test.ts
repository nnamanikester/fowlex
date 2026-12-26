import { describe, expect, it } from "vitest";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { offlineMoreGuidesMigration } from "./2027-01-23-offline-more-guides";
import { MIGRATIONS } from "./index";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => offlineMoreGuidesMigration.up({ dryRun, log: () => {} });

describe("migration: adding items, houses and people offline, in the guides", () => {
  it("runs after the guides for adding customers and suppliers offline", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2027-01-23-offline-more-guides")).toBe(ids.indexOf("2027-01-22-offline-adds-guides") + 1);
  });

  it("refreshes the guides once, unless staff edited them", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    await HelpArticleModel.updateMany(
      { slug: { $in: ["feed-and-stock", "book-a-batch"] } },
      { $set: { body: "Old words." } },
    );
    await HelpArticleModel.updateOne(
      { slug: "run-payroll" },
      { $set: { body: "Staff's words.", updatedBy: "a".repeat(24) } },
    );
    expect(await run(true)).toEqual({ refreshed: 2 });
    expect(await run()).toEqual({ refreshed: 2 });
    expect((await HelpArticleModel.findOne({ slug: "book-a-batch" }).lean())!.body).toContain(
      "use the house already there",
    );
    expect((await HelpArticleModel.findOne({ slug: "run-payroll" }).lean())!.body).toBe("Staff's words.");
    expect(await run()).toEqual({ refreshed: 0 });
  });
});

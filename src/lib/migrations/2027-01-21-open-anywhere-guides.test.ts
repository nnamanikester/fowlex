import { describe, expect, it } from "vitest";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { openAnywhereGuidesMigration } from "./2027-01-21-open-anywhere-guides";
import { MIGRATIONS } from "./index";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => openAnywhereGuidesMigration.up({ dryRun, log: () => {} });

describe("migration: flows opened from anywhere, in the guides", () => {
  it("runs after the guides for adding items, houses and people", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2027-01-21-open-anywhere-guides")).toBe(ids.indexOf("2027-01-20-add-more-guides") + 1);
  });

  it("refreshes the guides once, unless staff edited them", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    await HelpArticleModel.updateMany(
      { slug: { $in: ["today-at-a-glance", "send-an-invoice", "record-an-expense"] } },
      { $set: { body: "Old words." } },
    );
    await HelpArticleModel.updateOne(
      { slug: "customers-and-contracts" },
      { $set: { body: "Staff's words.", updatedBy: "a".repeat(24) } },
    );
    expect(await run(true)).toEqual({ refreshed: 3 });
    expect(await run()).toEqual({ refreshed: 3 });
    expect((await HelpArticleModel.findOne({ slug: "send-an-invoice" }).lean())!.body).toContain("Write an invoice");
    expect((await HelpArticleModel.findOne({ slug: "customers-and-contracts" }).lean())!.body).toBe("Staff's words.");
    expect(await run()).toEqual({ refreshed: 0 });
  });
});

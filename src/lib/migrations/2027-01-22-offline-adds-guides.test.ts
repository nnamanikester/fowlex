import { describe, expect, it } from "vitest";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { offlineAddsGuidesMigration } from "./2027-01-22-offline-adds-guides";
import { MIGRATIONS } from "./index";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => offlineAddsGuidesMigration.up({ dryRun, log: () => {} });

describe("migration: adding customers and suppliers offline, in the guides", () => {
  it("runs after the guides for flows opened from anywhere", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2027-01-22-offline-adds-guides")).toBe(ids.indexOf("2027-01-21-open-anywhere-guides") + 1);
  });

  it("refreshes the guides once, unless staff edited them", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    await HelpArticleModel.updateOne({ slug: "customers-and-contracts" }, { $set: { body: "Old words." } });
    await HelpArticleModel.updateOne(
      { slug: "suppliers" },
      { $set: { body: "Staff's words.", updatedBy: "a".repeat(24) } },
    );
    expect(await run(true)).toEqual({ refreshed: 1 });
    expect(await run()).toEqual({ refreshed: 1 });
    expect((await HelpArticleModel.findOne({ slug: "customers-and-contracts" }).lean())!.body).toContain("No signal?");
    expect((await HelpArticleModel.findOne({ slug: "suppliers" }).lean())!.body).toBe("Staff's words.");
    expect(await run()).toEqual({ refreshed: 0 });
  });
});

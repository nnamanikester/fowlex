import { describe, expect, it } from "vitest";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { addInPickersGuidesMigration } from "./2027-01-19-add-in-pickers-guides";
import { MIGRATIONS } from "./index";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => addInPickersGuidesMigration.up({ dryRun, log: () => {} });

describe("migration: adding from a pick, in the guides", () => {
  it("runs after the store check guides", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2027-01-19-add-in-pickers-guides")).toBe(ids.indexOf("2027-01-18-store-check-guides") + 1);
  });

  it("refreshes the guides once, unless staff edited them", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    await HelpArticleModel.updateMany(
      { slug: { $in: ["sell-now", "take-orders", "customers-and-contracts"] } },
      { $set: { body: "Old words." } },
    );
    // Staff wrote the supplier guide themselves: it's theirs.
    await HelpArticleModel.updateOne(
      { slug: "suppliers" },
      { $set: { body: "Staff's words.", updatedBy: "a".repeat(24) } },
    );
    expect(await run(true)).toEqual({ refreshed: 3 });
    expect(await run()).toEqual({ refreshed: 3 });
    const contracts = await HelpArticleModel.findOne({ slug: "customers-and-contracts" }).lean();
    expect(contracts!.body).toContain("Add a new customer");
    expect((await HelpArticleModel.findOne({ slug: "suppliers" }).lean())!.body).toBe("Staff's words.");
    expect(await run()).toEqual({ refreshed: 0 });
  });
});

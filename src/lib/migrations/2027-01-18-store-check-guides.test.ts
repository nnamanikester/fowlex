import { describe, expect, it } from "vitest";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { storeCheckGuidesMigration } from "./2027-01-18-store-check-guides";
import { MIGRATIONS } from "./index";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => storeCheckGuidesMigration.up({ dryRun, log: () => {} });

describe("migration: the store check guide", () => {
  it("runs after the store check guide", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2027-01-18-store-check-guides")).toBe(ids.indexOf("2027-01-17-batch-feed-guides") + 1);
  });

  it("refreshes the count guide once, unless staff edited it", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    await HelpArticleModel.updateOne({ slug: "count-the-store" }, { $set: { body: "Old words." } });
    expect(await run(true)).toEqual({ refreshed: 1 });
    expect(await run()).toEqual({ refreshed: 1 });
    expect((await HelpArticleModel.findOne({ slug: "count-the-store" }).lean())!.body).toContain(
      "## When more went than the birds could eat",
    );
    expect(await run()).toEqual({ refreshed: 0 });
  });
});

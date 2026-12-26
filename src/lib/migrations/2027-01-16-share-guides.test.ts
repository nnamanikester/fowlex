import { describe, expect, it } from "vitest";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { shareGuidesMigration } from "./2027-01-16-share-guides";
import { MIGRATIONS } from "./index";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => shareGuidesMigration.up({ dryRun, log: () => {} });

describe("migration: the sharing guide", () => {
  it("runs after the count guides", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2027-01-16-share-guides")).toBe(ids.indexOf("2027-01-15-count-guides") + 1);
  });

  it("refreshes the count guide once, unless staff edited it", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    await HelpArticleModel.updateOne({ slug: "count-the-store" }, { $set: { body: "Old words." } });
    expect(await run(true)).toEqual({ refreshed: 1 });
    expect(await run()).toEqual({ refreshed: 1 });
    expect((await HelpArticleModel.findOne({ slug: "count-the-store" }).lean())!.body).toContain("## Who used it");
    expect(await run()).toEqual({ refreshed: 0 });
  });
});

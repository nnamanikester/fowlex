import { describe, expect, it } from "vitest";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { batchFeedGuidesMigration } from "./2027-01-17-batch-feed-guides";
import { MIGRATIONS } from "./index";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => batchFeedGuidesMigration.up({ dryRun, log: () => {} });

describe("migration: the batch feed guide", () => {
  it("runs after the sharing guide", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2027-01-17-batch-feed-guides")).toBe(ids.indexOf("2027-01-16-share-guides") + 1);
  });

  it("refreshes the batch guide once, unless staff edited it", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    await HelpArticleModel.updateOne({ slug: "follow-a-batch" }, { $set: { body: "Old words." } });
    expect(await run(true)).toEqual({ refreshed: 1 });
    expect(await run()).toEqual({ refreshed: 1 });
    expect((await HelpArticleModel.findOne({ slug: "follow-a-batch" }).lean())!.body).toContain("Feed from counts");
    expect(await run()).toEqual({ refreshed: 0 });
  });
});

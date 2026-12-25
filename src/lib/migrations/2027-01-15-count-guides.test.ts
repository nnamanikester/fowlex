import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { countGuidesMigration } from "./2027-01-15-count-guides";
import { MIGRATIONS } from "./index";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => countGuidesMigration.up({ dryRun, log: () => {} });

describe("migration: the count guides", () => {
  it("runs after the counted stock guides", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2027-01-15-count-guides")).toBe(ids.indexOf("2027-01-14-counted-guides") + 1);
  });

  it("refreshes guides staff never edited, leaves edited ones, and is safe to run again", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    await HelpArticleModel.updateOne(
      { slug: "count-the-store" },
      { $set: { body: "2. Tap **Start counting**.", keywords: ["count"] } },
    );
    await HelpArticleModel.updateOne(
      { slug: "feed-and-stock" },
      { $set: { body: "Staff's own words.", updatedBy: new Types.ObjectId(), updatedByName: "Sade" } },
    );
    expect(await run(true)).toEqual({ refreshed: 1 });
    expect(await run()).toEqual({ refreshed: 1 });
    const count = (await HelpArticleModel.findOne({ slug: "count-the-store" }).lean())!;
    expect(count.body).toContain("**Save the count**");
    expect(count.keywords).toContain("charcoal");
    expect((await HelpArticleModel.findOne({ slug: "feed-and-stock" }).lean())!.body).toBe("Staff's own words.");
    expect(await run()).toEqual({ refreshed: 0 });
  });
});

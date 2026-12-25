import { describe, expect, it } from "vitest";
import { Types } from "mongoose";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { storeGuidesMigration } from "./2027-01-12-store-guides";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => storeGuidesMigration.up({ dryRun, log: () => {} });

describe("migration: the store guides", () => {
  it("refreshes guides staff never edited, leaves edited ones, and is safe to run again", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    // As the guide read before: one form, and none of the store's sheets.
    await HelpArticleModel.updateOne(
      { slug: "feed-and-stock" },
      { $set: { pages: ["/inventory"], body: "Enter its **Name**, **Kind** and **Counted in**." } },
    );
    await HelpArticleModel.updateOne(
      { slug: "count-the-store" },
      { $set: { body: "Staff's own words.", updatedBy: new Types.ObjectId(), updatedByName: "Sade" } },
    );
    expect(await run(true)).toEqual({ refreshed: 1 });
    expect((await HelpArticleModel.findOne({ slug: "feed-and-stock" }).lean())!.pages).toEqual(["/inventory"]);
    expect(await run()).toEqual({ refreshed: 1 });
    const stock = (await HelpArticleModel.findOne({ slug: "feed-and-stock" }).lean())!;
    expect(stock.pages).toEqual(expect.arrayContaining(["sheet:add-item", "sheet:stock-move", "sheet:equipment"]));
    expect(stock.body).toContain("What kind of thing is it?");
    expect((await HelpArticleModel.findOne({ slug: "count-the-store" }).lean())!.body).toBe("Staff's own words.");
    expect(await run()).toEqual({ refreshed: 0 });
  });
});

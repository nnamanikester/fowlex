import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { batchGuidesMigration } from "./2027-01-05-batch-guides";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => batchGuidesMigration.up({ dryRun, log: () => {} });

describe("migration: the batch and hatchery guides", () => {
  it("refreshes guides staff never edited, with the flows' screens, leaves edited ones, and is safe to run again", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    // As the guides read before the flows.
    await HelpArticleModel.updateOne(
      { slug: "book-a-batch" },
      { $set: { body: "Under **What they're for**, choose…", pages: ["sheet:book-batch"] } },
    );
    await HelpArticleModel.updateOne({ slug: "follow-a-batch" }, { $set: { pages: ["/batches"] } });
    await HelpArticleModel.updateOne(
      { slug: "hatchery" },
      { $set: { body: "Staff's own words.", updatedBy: new Types.ObjectId(), updatedByName: "Sade" } },
    );
    expect(await run(true)).toEqual({ refreshed: 2 });
    expect((await HelpArticleModel.findOne({ slug: "book-a-batch" }).lean())!.pages).toEqual(["sheet:book-batch"]);
    expect(await run()).toEqual({ refreshed: 2 });
    const book = (await HelpArticleModel.findOne({ slug: "book-a-batch" }).lean())!;
    expect(book.body).toContain("**Same as last time?**");
    expect(book.pages).toEqual(["sheet:book-batch", "sheet:chicks-in", "sheet:pick-up"]);
    expect((await HelpArticleModel.findOne({ slug: "follow-a-batch" }).lean())!.pages).toEqual([
      "/batches",
      "sheet:close-batch",
    ]);
    expect((await HelpArticleModel.findOne({ slug: "hatchery" }).lean())!.body).toBe("Staff's own words.");
    expect(await run()).toEqual({ refreshed: 0 });
  });
});

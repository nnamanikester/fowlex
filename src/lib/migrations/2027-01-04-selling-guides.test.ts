import { describe, expect, it } from "vitest";
import { Types } from "mongoose";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { sellingGuidesMigration } from "./2027-01-04-selling-guides";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => sellingGuidesMigration.up({ dryRun, log: () => {} });

describe("migration: the selling guides", () => {
  it("refreshes guides staff never edited, leaves edited ones, and is safe to run again", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    // As the guides read before: one sheet, and no Record a payment screen.
    await HelpArticleModel.updateOne({ slug: "sell-now" }, { $set: { body: "Tap **Add their name or phone**." } });
    await HelpArticleModel.updateOne(
      { slug: "send-an-invoice" },
      { $set: { pages: ["/invoices", "sheet:new-invoice"], body: "Enter the **Amount paid**." } },
    );
    await HelpArticleModel.updateOne(
      { slug: "take-orders" },
      { $set: { body: "Staff's own words.", updatedBy: new Types.ObjectId(), updatedByName: "Sade" } },
    );
    expect(await run(true)).toEqual({ refreshed: 2 });
    expect((await HelpArticleModel.findOne({ slug: "sell-now" }).lean())!.body).toBe(
      "Tap **Add their name or phone**.",
    );
    expect(await run()).toEqual({ refreshed: 2 });
    expect((await HelpArticleModel.findOne({ slug: "sell-now" }).lean())!.body).toContain("Someone walking in");
    const invoice = (await HelpArticleModel.findOne({ slug: "send-an-invoice" }).lean())!;
    expect(invoice.pages).toContain("sheet:payment");
    expect(invoice.body).toContain("They paid only part of it");
    expect((await HelpArticleModel.findOne({ slug: "take-orders" }).lean())!.body).toBe("Staff's own words.");
    expect(await run()).toEqual({ refreshed: 0 });
  });
});

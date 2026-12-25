import { describe, expect, it } from "vitest";
import { Types } from "mongoose";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { customerGuidesMigration } from "./2027-01-10-customer-guides";
import { MIGRATIONS } from "./index";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => customerGuidesMigration.up({ dryRun, log: () => {} });

describe("migration: the customer, supplier, contract and invoice guides", () => {
  it("refreshes guides staff never edited, leaves edited ones, and is safe to run again", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    // As the guides read before: one form each, and no sheets of their own.
    await HelpArticleModel.updateOne(
      { slug: "customers-and-contracts" },
      { $set: { pages: ["/customers", "/contracts"], body: "Choose the **Kind of customer**." } },
    );
    await HelpArticleModel.updateOne({ slug: "send-an-invoice" }, { $set: { body: "Tap **Create and send**." } });
    await HelpArticleModel.updateOne(
      { slug: "suppliers" },
      { $set: { body: "Staff's own words.", updatedBy: new Types.ObjectId(), updatedByName: "Sade" } },
    );
    expect(await run(true)).toEqual({ refreshed: 2 });
    expect((await HelpArticleModel.findOne({ slug: "send-an-invoice" }).lean())!.body).toBe("Tap **Create and send**.");
    expect(await run()).toEqual({ refreshed: 2 });
    const customers = (await HelpArticleModel.findOne({ slug: "customers-and-contracts" }).lean())!;
    expect(customers.pages).toEqual(["/customers", "/contracts", "sheet:customer", "sheet:contract"]);
    expect(customers.body).toContain("How often do they take birds?");
    const invoice = (await HelpArticleModel.findOne({ slug: "send-an-invoice" }).lean())!;
    expect(invoice.body).toContain("Who are you billing?");
    // The selling guides' change to it stays: Record a payment's screen is still listed.
    expect(invoice.pages).toContain("sheet:payment");
    expect((await HelpArticleModel.findOne({ slug: "suppliers" }).lean())!.body).toBe("Staff's own words.");
    expect(await run()).toEqual({ refreshed: 0 });
  });

  it("runs after the selling guides, which refresh the invoice guide too", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2027-01-10-customer-guides")).toBeGreaterThan(ids.indexOf("2027-01-04-selling-guides"));
  });
});

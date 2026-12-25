import { describe, expect, it } from "vitest";
import { Types } from "mongoose";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { peopleGuidesMigration } from "./2027-01-07-people-guides";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => peopleGuidesMigration.up({ dryRun, log: () => {} });

describe("migration: the payroll guides", () => {
  it("refreshes guides staff never edited, leaves edited ones, and is safe to run again", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    // As the guides read before: the form's fields, and no sheets of their own.
    await HelpArticleModel.updateOne(
      { slug: "people-and-attendance" },
      { $set: { body: "Under **Paid**, choose **Monthly**.", pages: ["/people"] } },
    );
    await HelpArticleModel.updateOne(
      { slug: "run-payroll" },
      { $set: { body: "Staff's own words.", updatedBy: new Types.ObjectId(), updatedByName: "Sade" } },
    );
    expect(await run(true)).toEqual({ refreshed: 1 });
    expect((await HelpArticleModel.findOne({ slug: "people-and-attendance" }).lean())!.pages).toEqual(["/people"]);
    expect(await run()).toEqual({ refreshed: 1 });
    const people = (await HelpArticleModel.findOne({ slug: "people-and-attendance" }).lean())!;
    expect(people.body).toContain("No phone, next");
    expect(people.pages).toEqual(["/people", "sheet:add-person"]);
    expect((await HelpArticleModel.findOne({ slug: "run-payroll" }).lean())!.body).toBe("Staff's own words.");
    expect(await run()).toEqual({ refreshed: 0 });
  });

  it("brings a pages-only change too", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    await HelpArticleModel.updateOne({ slug: "run-payroll" }, { $set: { pages: ["/payroll", "sheet:pay-run"] } });
    expect(await run()).toEqual({ refreshed: 1 });
    expect((await HelpArticleModel.findOne({ slug: "run-payroll" }).lean())!.pages).toContain("sheet:advance");
  });
});

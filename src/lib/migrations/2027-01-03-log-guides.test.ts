import { describe, expect, it } from "vitest";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { logGuidesMigration } from "./2027-01-03-log-guides";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";
import { Types } from "mongoose";

setupTestDb();

const run = (dryRun = false) => logGuidesMigration.up({ dryRun, log: () => {} });

describe("migration: the daily log guides", () => {
  it("refreshes guides staff never edited, leaves edited ones, and is safe to run again", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    // As the guides read before: the switch between the two logs.
    await HelpArticleModel.updateOne({ slug: "log-the-day" }, { $set: { body: "Tap **Use the simple log**." } });
    await HelpArticleModel.updateOne(
      { slug: "detailed-daily-log" },
      { $set: { body: "Staff's own words.", updatedBy: new Types.ObjectId(), updatedByName: "Sade" } },
    );
    expect(await run(true)).toEqual({ refreshed: 1 });
    expect((await HelpArticleModel.findOne({ slug: "log-the-day" }).lean())!.body).toBe("Tap **Use the simple log**.");
    expect(await run()).toEqual({ refreshed: 1 });
    const simple = (await HelpArticleModel.findOne({ slug: "log-the-day" }).lean())!;
    expect(simple.title).toBe("Log the day");
    expect(simple.body).not.toContain("Use the simple log");
    expect((await HelpArticleModel.findOne({ slug: "detailed-daily-log" }).lean())!.body).toBe("Staff's own words.");
    expect(await run()).toEqual({ refreshed: 0 });
  });
});

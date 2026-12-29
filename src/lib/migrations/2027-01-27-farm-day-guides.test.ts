import { describe, expect, it } from "vitest";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { farmDayGuidesMigration } from "./2027-01-27-farm-day-guides";
import { MIGRATIONS } from "./index";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => farmDayGuidesMigration.up({ dryRun, log: () => {} });

describe("migration: the farm's day, in the guides", () => {
  it("runs last, after the store is counted again", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2027-01-27-farm-day-guides")).toBe(ids.indexOf("2027-01-26-counted-again") + 1);
  });

  it("rewrites the daily log guides once, unless staff edited them", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    await HelpArticleModel.updateMany(
      { slug: { $in: ["log-the-day", "detailed-daily-log"] } },
      { $set: { body: "Which batch? Old words." } },
    );
    await HelpArticleModel.updateOne(
      { slug: "today-at-a-glance" },
      { $set: { body: "Staff's words.", updatedBy: "a".repeat(24) } },
    );
    expect(await run(true)).toEqual({ refreshed: 2 });
    expect(await run()).toEqual({ refreshed: 2 });
    const log = (await HelpArticleModel.findOne({ slug: "log-the-day" }).lean())!;
    expect(log.body).toContain("Is everything alright on the farm today?");
    expect(log.body).not.toContain("Which batch?");
    expect((await HelpArticleModel.findOne({ slug: "detailed-daily-log" }).lean())!.title).toBe(
      "Change a day, or log one you missed",
    );
    expect((await HelpArticleModel.findOne({ slug: "today-at-a-glance" }).lean())!.body).toBe("Staff's words.");
    expect(await run()).toEqual({ refreshed: 0 });
  });
});

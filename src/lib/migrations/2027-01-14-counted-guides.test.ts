import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { countedGuidesMigration } from "./2027-01-14-counted-guides";
import { MIGRATIONS } from "./index";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => countedGuidesMigration.up({ dryRun, log: () => {} });

describe("migration: the counted stock guides", () => {
  it("runs after the counted items", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2027-01-14-counted-guides")).toBe(ids.indexOf("2027-01-13-counted-items") + 1);
  });

  it("refreshes guides staff never edited, leaves edited ones, and is safe to run again", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    // As the guides read before counting.
    await HelpArticleModel.updateOne(
      { slug: "log-the-day" },
      { $set: { body: "5. **Feed**: show how full the open bag was…" } },
    );
    await HelpArticleModel.updateOne({ slug: "detailed-daily-log" }, { $set: { summary: "Old words." } });
    await HelpArticleModel.updateOne(
      { slug: "vaccines-and-medicine" },
      { $set: { body: "Staff's own words.", updatedBy: new Types.ObjectId(), updatedByName: "Sade" } },
    );
    expect(await run(true)).toEqual({ refreshed: 2 });
    expect((await HelpArticleModel.findOne({ slug: "log-the-day" }).lean())!.body).toContain("**Feed**: show");
    expect(await run()).toEqual({ refreshed: 2 });
    const day = (await HelpArticleModel.findOne({ slug: "log-the-day" }).lean())!;
    expect(day.body).toContain("Is everything alright on the farm today?");
    expect(day.body).not.toContain("**Feed**: show");
    expect((await HelpArticleModel.findOne({ slug: "vaccines-and-medicine" }).lean())!.body).toBe("Staff's own words.");
    expect(await run()).toEqual({ refreshed: 0 });
  });
});

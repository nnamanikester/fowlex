import { describe, expect, it } from "vitest";
import { Types } from "mongoose";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { settingsGuidesMigration } from "./2027-01-11-settings-guides";
import { MIGRATIONS } from "./index";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => settingsGuidesMigration.up({ dryRun, log: () => {} });

describe("migration: the settings, team, wallet and hatchery guides", () => {
  it("refreshes guides staff never edited, leaves edited ones, and is safe to run again", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    // As the guides read before: one long form, and no sheets of their own.
    await HelpArticleModel.updateOne(
      { slug: "business-settings" },
      { $set: { pages: ["/settings"], body: "Tap **Save changes**." } },
    );
    await HelpArticleModel.updateOne(
      { slug: "invite-your-team" },
      { $set: { pages: ["/settings/users"], body: "Choose their **Role**." } },
    );
    await HelpArticleModel.updateOne(
      { slug: "online-payments-and-wallet" },
      { $set: { body: "Staff's own words.", updatedBy: new Types.ObjectId(), updatedByName: "Sade" } },
    );
    expect(await run(true)).toEqual({ refreshed: 2 });
    expect((await HelpArticleModel.findOne({ slug: "business-settings" }).lean())!.body).toBe("Tap **Save changes**.");
    expect(await run()).toEqual({ refreshed: 2 });
    const settings = (await HelpArticleModel.findOne({ slug: "business-settings" }).lean())!;
    expect(settings.pages).toEqual(["/settings", "sheet:farm", "sheet:house"]);
    expect(settings.body).toContain("Fowlex asks just that question.");
    const team = (await HelpArticleModel.findOne({ slug: "invite-your-team" }).lean())!;
    expect(team.pages).toEqual(["/settings/users", "sheet:invite"]);
    expect(team.body).toContain("**What do they do?**");
    expect((await HelpArticleModel.findOne({ slug: "online-payments-and-wallet" }).lean())!.body).toBe(
      "Staff's own words.",
    );
    expect(await run()).toEqual({ refreshed: 0 });
  });

  it("runs after the batch and selling guides", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    const at = ids.indexOf("2027-01-11-settings-guides");
    // The batch guides refresh the hatchery guide too: this runs after, so it ends as the seeds have it.
    expect(at).toBeGreaterThan(ids.indexOf("2027-01-05-batch-guides"));
    expect(at).toBeGreaterThan(ids.indexOf("2027-01-04-selling-guides"));
  });
});

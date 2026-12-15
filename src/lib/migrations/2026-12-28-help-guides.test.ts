import { existsSync, statSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { MIGRATIONS } from "./index";
import { HELP_CATEGORY_KEYS, HELP_SCREEN_KEYS } from "@/lib/help/catalog";
import { imagesOf, parseMarkdown } from "@/lib/help/markdown";
import { SEED_GUIDES } from "@/lib/help/seed-guides";
import { HelpArticleModel } from "@/models/help-article";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => helpGuidesMigration.up({ dryRun, log: () => {} });

describe("the help guides migration", () => {
  it("is listed after the set-up migration", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2026-12-28-help-guides")).toBe(ids.indexOf("2026-12-27-set-up") + 1);
  });

  it("seeds a real first set of short guides, covering every screen and topic", () => {
    expect(SEED_GUIDES.length).toBeGreaterThanOrEqual(15);
    expect(new Set(SEED_GUIDES.map((g) => g.slug)).size).toBe(SEED_GUIDES.length);
    const screens = new Set(SEED_GUIDES.flatMap((g) => g.pages));
    for (const screen of HELP_SCREEN_KEYS) expect(screens, screen).toContain(screen);
    for (const g of SEED_GUIDES) {
      expect(HELP_CATEGORY_KEYS).toContain(g.category);
      expect(g.summary.length, g.slug).toBeLessThanOrEqual(140);
      const blocks = parseMarkdown(g.body);
      expect(blocks.filter((b) => b.t === "tip").length, g.slug).toBeLessThanOrEqual(1);
      expect(
        blocks.some((b) => b.t === "ol"),
        `${g.slug} has numbered steps`,
      ).toBe(true);
      // Every picture says what it shows, and is one of the committed screenshots.
      for (const image of imagesOf(g.body)) {
        expect(image.alt, g.slug).not.toBe("");
        expect(image.src).toMatch(/^\/help\/shots\/[a-z0-9-]+\.webp$/);
        const file = `public${image.src}`;
        expect(existsSync(file), file).toBe(true);
        // Small, for phones on mobile data.
        expect(statSync(file).size, file).toBeLessThan(80_000);
      }
    }
  });

  it("adds the guides published, never overwrites one staff changed, and is safe to run again", async () => {
    const [first, second] = SEED_GUIDES;
    await HelpArticleModel.create({
      slug: first.slug,
      title: "Edited by support",
      category: first.category,
      body: "Our own words.",
      status: "draft",
    });

    expect(await run(true)).toEqual({ added: SEED_GUIDES.length - 1, kept: 1 });
    expect(await HelpArticleModel.countDocuments()).toBe(1);

    expect(await run()).toEqual({ added: SEED_GUIDES.length - 1, kept: 1 });
    expect(await HelpArticleModel.countDocuments()).toBe(SEED_GUIDES.length);
    expect(await HelpArticleModel.findOne({ slug: first.slug }).lean()).toMatchObject({
      title: "Edited by support",
      status: "draft",
    });
    expect(await HelpArticleModel.findOne({ slug: second.slug }).lean()).toMatchObject({
      title: second.title,
      status: "published",
      helpful: { yes: 0, no: 0 },
      publishedAt: expect.any(Date),
    });

    expect(await run()).toEqual({ added: 0, kept: SEED_GUIDES.length });
  });
});

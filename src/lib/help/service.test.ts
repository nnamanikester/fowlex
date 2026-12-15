import mongoose from "mongoose";
import { describe, expect, it } from "vitest";

import { forRole, HELP_SCREEN_KEYS, isHelpScreen } from "./catalog";
import { guideBySlug, guideForScreen, publishedGuides, voteOnGuide } from "./service";
import { HelpArticleModel } from "@/models/help-article";
import { HelpVoteModel } from "@/models/help-vote";
import { setupTestDb } from "@/test/db";

setupTestDb();

const owner = { role: "owner" as const, accountId: String(new mongoose.Types.ObjectId()) };
const staff = { role: "staff" as const, accountId: String(new mongoose.Types.ObjectId()) };

const write = (slug: string, fields: Record<string, unknown> = {}) =>
  HelpArticleModel.create({
    slug,
    title: slug.replace(/-/g, " "),
    summary: `About ${slug}`,
    category: "stock",
    body: `1. Open **${slug}**.`,
    status: "published",
    ...fields,
  });

describe("the help centre's catalog", () => {
  it("knows the screens and who a guide is for", () => {
    expect(HELP_SCREEN_KEYS).toContain("/log");
    expect(isHelpScreen("sheet:sell-now")).toBe(true);
    expect(isHelpScreen("/nowhere")).toBe(false);
    expect(forRole([], "staff")).toBe(true);
    expect(forRole(null, "staff")).toBe(true);
    expect(forRole(["owner"], "staff")).toBe(false);
    expect(forRole(["owner", "staff"], "staff")).toBe(true);
  });
});

describe("reading guides", () => {
  it("lists the published guides a role may read, by topic and order, with their words", async () => {
    await write("count-the-store", { order: 2, roles: ["owner", "staff"] });
    await write("feed-and-stock", { order: 1, keywords: ["bags"] });
    await write("book-a-batch", { category: "getting-started" });
    await write("billing", { category: "billing", roles: ["owner"] });
    await write("draft-guide", { status: "draft" });

    expect((await publishedGuides(owner)).map((g) => g.slug)).toEqual([
      "book-a-batch",
      "feed-and-stock",
      "count-the-store",
      "billing",
    ]);
    const forStaff = await publishedGuides(staff);
    expect(forStaff.map((g) => g.slug)).toEqual(["book-a-batch", "feed-and-stock", "count-the-store"]);
    expect(forStaff[1]).toEqual({
      slug: "feed-and-stock",
      title: "feed and stock",
      summary: "About feed-and-stock",
      category: "stock",
      keywords: ["bags"],
      popular: false,
      text: "Open feed-and-stock.",
    });
    await expect(publishedGuides({ role: "customer" })).rejects.toMatchObject({ status: 403 });
  });

  it("opens one guide with the person's vote and related guides; drafts and others' guides aren't found", async () => {
    await write("feed-and-stock", { keywords: ["feed", "bags"], order: 1 });
    await write("count-the-store", { order: 2 });
    await write("suppliers", { order: 3 });
    await write("sell-now", { category: "selling", keywords: ["bags"] });
    await write("orders", { category: "selling" });
    await write("billing", { category: "billing", roles: ["owner"] });
    await write("hidden", { status: "draft" });

    const guide = await guideBySlug(owner, "FEED-AND-STOCK");
    expect(guide).toMatchObject({
      slug: "feed-and-stock",
      body: "1. Open **feed-and-stock**.",
      helpful: { yes: 0, no: 0 },
      myVote: null,
    });
    expect(new Date(guide!.updatedAt).getTime()).toBeGreaterThan(0);
    // Its own topic first, then those sharing a word, three at most.
    expect(guide!.related.map((g) => g.slug)).toEqual(["count-the-store", "suppliers", "sell-now"]);

    expect(await guideBySlug(owner, "hidden")).toBeNull();
    expect(await guideBySlug(owner, "nothing")).toBeNull();
    expect(await guideBySlug(staff, "billing")).toBeNull();
    expect(await guideBySlug({ ...owner, accountId: "not-an-id" }, "billing")).toMatchObject({ myVote: null });
  });

  it("finds the guide that explains a screen, for that role, or none", async () => {
    await write("log-the-day", { category: "daily-log", pages: ["/log"], order: 1 });
    await write("detailed-log", { category: "daily-log", pages: ["/log"], order: 2 });
    await write("billing", { category: "billing", pages: ["/settings/billing"], roles: ["owner"] });
    await write("draft", { pages: ["/sales"], status: "draft" });

    expect(await guideForScreen(staff, "/log")).toEqual({
      slug: "log-the-day",
      title: "log the day",
      summary: "About log-the-day",
      body: "1. Open **log-the-day**.",
    });
    expect(await guideForScreen(owner, "/settings/billing")).toMatchObject({ slug: "billing" });
    expect(await guideForScreen(staff, "/settings/billing")).toBeNull();
    expect(await guideForScreen(owner, "/sales")).toBeNull();
  });
});

describe("was this helpful?", () => {
  it("counts one answer per person, changed when they change it", async () => {
    await write("feed-and-stock");
    expect(await voteOnGuide(owner, "feed-and-stock", true)).toEqual({ helpful: { yes: 1, no: 0 }, myVote: true });
    // The same answer again changes nothing.
    expect(await voteOnGuide(owner, "feed-and-stock", true)).toEqual({ helpful: { yes: 1, no: 0 }, myVote: true });
    // Changing it moves the count.
    expect(await voteOnGuide(owner, "feed-and-stock", false)).toEqual({ helpful: { yes: 0, no: 1 }, myVote: false });
    expect(await voteOnGuide(staff, "feed-and-stock", true)).toEqual({ helpful: { yes: 1, no: 1 }, myVote: true });
    // A first "no", changed to yes.
    const finance = { role: "finance" as const, accountId: String(new mongoose.Types.ObjectId()) };
    expect(await voteOnGuide(finance, "feed-and-stock", false)).toEqual({ helpful: { yes: 1, no: 2 }, myVote: false });
    expect(await voteOnGuide(finance, "feed-and-stock", true)).toEqual({ helpful: { yes: 2, no: 1 }, myVote: true });
    expect(await HelpVoteModel.countDocuments()).toBe(3);
    expect((await guideBySlug(owner, "feed-and-stock"))!.myVote).toBe(false);
    expect((await guideBySlug(staff, "feed-and-stock"))!.myVote).toBe(true);
  });

  it("needs a yes or no, on a published guide the person may read", async () => {
    await write("billing", { roles: ["owner"] });
    await write("draft", { status: "draft" });
    await expect(voteOnGuide(owner, "billing", "yes")).rejects.toMatchObject({ status: 400, field: "helpful" });
    await expect(voteOnGuide(staff, "billing", true)).rejects.toMatchObject({ status: 404 });
    await expect(voteOnGuide(owner, "draft", true)).rejects.toMatchObject({ status: 404 });
    await expect(voteOnGuide({ ...owner, role: "customer" }, "billing", true)).rejects.toMatchObject({ status: 403 });
  });
});

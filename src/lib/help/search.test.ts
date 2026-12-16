import { describe, expect, it } from "vitest";

import { plainText } from "./markdown";
import { buildIndex, distance, normalise, search, searchGuides, singular, words } from "./search";
import { SEED_GUIDES } from "./seed-guides";

const guide = (slug: string, title: string, fields: { summary?: string; keywords?: string[]; text?: string } = {}) => ({
  slug,
  title,
  summary: fields.summary ?? "",
  keywords: fields.keywords ?? [],
  text: fields.text ?? "",
});

/** The guides Fowlex ships with, as the help centre searches them. */
const SEEDED = SEED_GUIDES.map((g) => ({ ...g, text: plainText(g.body) }));
const about = (g: (typeof SEEDED)[number], ...stems: string[]) =>
  stems.some((s) => normalise(`${g.title} ${g.keywords.join(" ")}`).includes(s));

describe("searching the help centre", () => {
  it("finds the feed guides for “feed” (the plan's check), best first", () => {
    const hits = searchGuides(SEEDED, "feed");
    expect(hits.length).toBeGreaterThanOrEqual(2);
    // Every guide about feed is found, and the first answers are about feed.
    for (const g of SEEDED.filter((g) => about(g, "feed"))) expect(hits.map((h) => h.guide.slug)).toContain(g.slug);
    expect(hits.slice(0, 2).every((h) => about(h.guide, "feed"))).toBe(true);
  });

  it("forgives a typo, a plural and capitals: “vacine”, “Feeds”", () => {
    const vaccines = searchGuides(SEEDED, "vacine");
    expect(vaccines.length).toBeGreaterThan(0);
    expect(about(vaccines[0].guide, "vaccin")).toBe(true);
    expect(searchGuides(SEEDED, "Feeds").map((h) => h.guide.slug)).toEqual(
      searchGuides(SEEDED, "feed").map((h) => h.guide.slug),
    );
  });

  it("knows farmers' words: “bags” is feed, “drugs” is medicine, “cash” is money", () => {
    expect(about(searchGuides(SEEDED, "bags")[0].guide, "feed", "bag")).toBe(true);
    expect(about(searchGuides(SEEDED, "drugs")[0].guide, "vaccin", "medicine", "drug")).toBe(true);
    const index = buildIndex([guide("money", "Getting paid", { keywords: ["money"] }), guide("other", "Batches")]);
    expect(search(index, "cash").map((h) => h.guide.slug)).toEqual(["money"]);
  });

  it("ranks a title over keywords, keywords over the summary, the summary over the body", () => {
    const index = buildIndex([
      guide("body", "Alpha", { text: "about feed here" }),
      guide("summary", "Beta", { summary: "feed" }),
      guide("keyword", "Gamma", { keywords: ["feed"] }),
      guide("title", "Feed the birds"),
    ]);
    expect(search(index, "feed").map((h) => h.guide.slug)).toEqual(["title", "keyword", "summary", "body"]);
  });

  it("matches the word being typed as a beginning, and every word of the question", () => {
    const index = buildIndex([
      guide("vaccines", "Vaccines and medicine"),
      guide("sell", "Sell birds now"),
      guide("log", "The daily log", { text: "record deaths of birds" }),
    ]);
    expect(search(index, "vacc").map((h) => h.guide.slug)).toEqual(["vaccines"]);
    // A finished word isn't a beginning: "sel " is not "sell".
    expect(search(index, "sel ")).toEqual([]);
    // Both words: only the log has birds and deaths.
    expect(search(index, "birds deaths").map((h) => h.guide.slug)).toEqual(["log"]);
    // None has both: the best partial matches show.
    expect(search(index, "birds zebra").map((h) => h.guide.slug)).toEqual(["sell", "log"]);
    expect(search(index, "   ")).toEqual([]);
    expect(search(index, "zzzz")).toEqual([]);
    expect(search(index, "vaccine", 0)).toEqual([]);
  });

  it("makes words plain and singular, and counts the edits between them", () => {
    expect(normalise("  Fèed—Bags! ")).toBe("feed bags");
    expect(words("Batches, feeds, flies, glass, virus, axis, box")).toEqual([
      "batch",
      "feed",
      "fly",
      "glass",
      "virus",
      "axis",
      "box",
    ]);
    expect(singular("eggs")).toBe("egg");
    expect(singular("bus")).toBe("bus");
    expect(distance("vacine", "vaccine")).toBe(1);
    expect(distance("vaccnie", "vaccine")).toBe(1);
    expect(distance("feed", "food")).toBe(2);
    expect(distance("a", "abcdef")).toBe(3);
    expect(distance("abcdef", "uvwxyz", 1)).toBe(2);
  });
});

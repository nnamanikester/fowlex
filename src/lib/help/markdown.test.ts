import { describe, expect, it } from "vitest";

import { imagesOf, parseInline, parseMarkdown, plainText, safeUrl } from "./markdown";

describe("a guide's Markdown", () => {
  it("reads headings, steps, bullets, a tip and pictures", () => {
    const blocks = parseMarkdown(
      [
        "# Book chicks",
        "Do this when the chicks arrive.",
        "It takes a minute.",
        "",
        "## Steps",
        "1. Open **Batches**.",
        "2. Tap **Book chicks**.",
        "   Pick the house.",
        "",
        "3. Save.",
        "",
        "- Starter feed",
        "* Water",
        "",
        "![The Batches page](/help/shots/batches.webp)",
        "> **Tip:** Count the boxes.",
        ">",
        "> Then count the birds.",
        "### Small heading ###",
        "4) Fourth",
      ].join("\r\n"),
    );
    expect(blocks.map((b) => b.t)).toEqual(["h", "p", "h", "ol", "ul", "img", "tip", "h", "ol"]);
    expect(blocks[0]).toEqual({ t: "h", level: 2, c: [{ t: "text", v: "Book chicks" }] });
    expect(blocks[1]).toEqual({ t: "p", c: [{ t: "text", v: "Do this when the chicks arrive. It takes a minute." }] });
    const steps = blocks[3] as Extract<(typeof blocks)[number], { t: "ol" }>;
    expect(steps.start).toBe(1);
    expect(steps.items).toHaveLength(3);
    expect(steps.items[1]).toEqual([
      { t: "text", v: "Tap " },
      { t: "strong", c: [{ t: "text", v: "Book chicks" }] },
      { t: "text", v: ". Pick the house." },
    ]);
    expect(blocks[4]).toMatchObject({ t: "ul", items: [[{ v: "Starter feed" }], [{ v: "Water" }]] });
    expect(blocks[5]).toEqual({ t: "img", src: "/help/shots/batches.webp", alt: "The Batches page" });
    expect(blocks[6]).toMatchObject({
      t: "tip",
      c: [[{ t: "strong" }, { v: " Count the boxes." }], [{ v: "Then count the birds." }]],
    });
    expect(blocks[7]).toMatchObject({ t: "h", level: 3, c: [{ v: "Small heading" }] });
    expect(blocks[8]).toMatchObject({ t: "ol", start: 4 });
  });

  it("ends a list at a paragraph, and switches between numbered and bulleted", () => {
    expect(parseMarkdown("1. One\n- Two\nAfter").map((b) => b.t)).toEqual(["ol", "ul", "p"]);
    expect(parseMarkdown("- One\n\nAfter").map((b) => b.t)).toEqual(["ul", "p"]);
    expect(parseMarkdown("")).toEqual([]);
    expect(parseMarkdown(">")).toEqual([]);
  });

  it("reads bold, italics, code and links inside a line, and leaves unclosed marks alone", () => {
    expect(parseInline("a *b* _c_ `d` [e](/f) snake_case **g 2 * h")).toEqual([
      { t: "text", v: "a " },
      { t: "em", c: [{ t: "text", v: "b" }] },
      { t: "text", v: " " },
      { t: "em", c: [{ t: "text", v: "c" }] },
      { t: "text", v: " " },
      { t: "code", v: "d" },
      { t: "text", v: " " },
      { t: "link", href: "/f", c: [{ t: "text", v: "e" }] },
      { t: "text", v: " snake_case **g 2 * h" },
    ]);
    expect(parseInline("__bold__ \\*not\\* `open")).toEqual([
      { t: "strong", c: [{ t: "text", v: "bold" }] },
      { t: "text", v: " *not* `open" },
    ]);
  });

  it("keeps out anything that isn't https or a path in the app", () => {
    expect(safeUrl("https://fowlex.com/pricing")).toBe("https://fowlex.com/pricing");
    expect(safeUrl(" /inventory ")).toBe("/inventory");
    for (const bad of [
      "javascript:alert(1)",
      "http://x.com",
      "//evil.com",
      "data:text/html,x",
      "",
      "word",
      "/a b",
      '/a"b',
    ])
      expect(safeUrl(bad)).toBeNull();
    // A link that isn't safe keeps its words; a picture that isn't is dropped.
    expect(parseInline("[Click](javascript:alert(1))")).toEqual([
      { t: "text", v: "Click" },
      { t: "text", v: ")" },
    ]);
    expect(parseMarkdown("![x](http://tracker.example/p.gif)")).toEqual([]);
  });

  it("treats raw HTML as words", () => {
    expect(parseMarkdown('<script>alert("x")</script>')).toEqual([
      { t: "p", c: [{ t: "text", v: '<script>alert("x")</script>' }] },
    ]);
  });

  it("gives its words without the marks, and its pictures", () => {
    const source = "## Feed\n1. Open **Inventory**\n- [Bags](/inventory)\n> Tip: `count`\n![A bag](/x.webp)\n\nDone";
    expect(plainText(source)).toBe("Feed Open Inventory Bags Tip: count A bag Done");
    expect(imagesOf(source)).toEqual([{ src: "/x.webp", alt: "A bag" }]);
  });
});

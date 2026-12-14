import { describe, expect, it } from "vitest";

import { SLUG_MAX, slugify } from "./slug";

describe("slugify", () => {
  it("makes a short, readable link name", () => {
    expect(slugify("Fowlex Farms")).toBe("fowlex-farms");
    expect(slugify("  Ọ̀ṣun Agro & Sons Ltd. ")).toBe("osun-agro-sons-ltd");
    expect(slugify("A--B__C")).toBe("a-b-c");
    expect(slugify("!!!")).toBe("");
  });

  it("stops at the longest a slug can be, never on a hyphen", () => {
    const slug = slugify(`${"a".repeat(SLUG_MAX - 1)} b`);
    expect(slug.length).toBeLessThanOrEqual(SLUG_MAX);
    expect(slug.endsWith("-")).toBe(false);
  });
});

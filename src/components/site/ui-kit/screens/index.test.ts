import { describe, expect, it } from "vitest";

import { filesOutsideIndex } from "@/test/indexes";

describe("the site's vector screens, one a file", () => {
  it("has every file in its index", () => {
    expect(filesOutsideIndex(__dirname)).toEqual([]);
  });
});

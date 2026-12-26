import { describe, expect, it } from "vitest";

import { filesOutsideIndex } from "@/test/indexes";

describe("the install pictures, one a file", () => {
  it("has every file in its index", () => {
    expect(filesOutsideIndex(__dirname)).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";

import { counted } from "./words";

describe("counts in words", () => {
  it("says one or many, with the plural it's given", () => {
    expect(counted(1, "farm")).toBe("1 farm");
    expect(counted(0, "farm")).toBe("0 farms");
    expect(counted(3, "farm")).toBe("3 farms");
    expect(counted(1, "person", "people")).toBe("1 person");
    expect(counted(6, "person", "people")).toBe("6 people");
    expect(counted(1200, "bird")).toBe("1,200 birds");
  });
});

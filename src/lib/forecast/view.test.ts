import { describe, expect, it } from "vitest";

import { MAX_AHEAD, readAhead } from "./view";

describe("how far a forecast looks", () => {
  it("takes 1 to 24 months from the address, else six", () => {
    expect(readAhead("12")).toBe(12);
    expect(readAhead("9")).toBe(9);
    expect(readAhead(String(MAX_AHEAD))).toBe(24);
    expect(readAhead("25")).toBe(6);
    expect(readAhead("0")).toBe(6);
    expect(readAhead("1.5")).toBe(6);
    expect(readAhead(undefined)).toBe(6);
  });
});

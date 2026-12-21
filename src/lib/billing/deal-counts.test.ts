import { describe, expect, it } from "vitest";

import { countsNow, forgoneNow } from "./deal-counts";

describe("what deals forgo now", () => {
  it("counts a deal in force only: not one still to start, nor one ended", () => {
    expect(countsNow({ state: "active" })).toBe(true);
    expect(countsNow({ state: "scheduled" })).toBe(false);
    expect(countsNow({ state: "ended" })).toBe(false);
    expect(
      forgoneNow([
        { state: "active", forgoneMonthlyKobo: 16_575_000 },
        { state: "scheduled", forgoneMonthlyKobo: 6_750_000 },
        { state: "ended", forgoneMonthlyKobo: 1_000 },
      ]),
    ).toBe(16_575_000);
    expect(forgoneNow([])).toBe(0);
  });
});

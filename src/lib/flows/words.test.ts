import { describe, expect, it } from "vitest";

import { dayWords, naira, unbroken } from "./words";

describe("the words flows say things in", () => {
  it("says naira without kobo unless there are some", () => {
    expect(naira(1_000_000)).toBe("₦10,000");
    expect(naira(123_450)).toBe("₦1,234.50");
  });

  it("says a day without its year when it's this year's", () => {
    expect(dayWords("2026-12-20", "2026-12-25")).toBe("20 Dec");
    expect(dayWords("2025-12-20", "2026-01-02")).toBe("20 Dec 2025");
  });

  it("keeps a code on one line", () => {
    expect(unbroken("INV-2026-0006")).toBe("INV\u20112026\u20110006");
  });
});

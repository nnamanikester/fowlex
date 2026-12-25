import { describe, expect, it } from "vitest";

import { COUNT_DAYS, countSentence, isCountDay, PARTS, partWords, weekdayOf } from "./count-left";

describe("the count's words", () => {
  it("says a count in one sentence, in bags and quarters or each thing's own unit", () => {
    expect(
      countSentence([
        { name: "Feed", unit: "bag", left: 3 },
        { name: "Charcoal", unit: "bag", left: 1.5 },
        { name: "Shavings", unit: "bag", left: 0.25 },
        { name: "Virkon S", unit: "litre", left: 6 },
        { name: "Diesel", unit: "litre", left: 0 },
      ]),
    ).toBe(
      "Feed: 3 bags left. Charcoal: 1½ bags left. Shavings: ¼ bag left. Virkon S: 6 litres left. Diesel: none left.",
    );
    expect(countSentence([])).toBe("");
    expect(PARTS.map(partWords)).toEqual(["", "¼", "½", "¾"]);
  });

  it("knows the days a reminder can come", () => {
    expect(COUNT_DAYS[0]).toBe("Sunday");
    expect(weekdayOf("2026-12-27")).toBe(0);
    expect(weekdayOf("2026-12-30")).toBe(3);
    expect([0, 6].every(isCountDay)).toBe(true);
    expect([7, -1, 1.5, "1"].some(isCountDay)).toBe(false);
  });
});

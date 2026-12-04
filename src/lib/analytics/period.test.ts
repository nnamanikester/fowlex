import { describe, expect, it } from "vitest";

import { customRange, monthIn, monthsOf, periodRange, readRange, wholeMonths } from "./period";

const TODAY = "2026-12-03";

describe("the periods to choose from", () => {
  it("covers last month, the last 30 days and last year, each against the same length before", () => {
    expect(periodRange("last-month", TODAY)).toEqual({
      period: "last-month",
      from: "2026-11-01",
      to: "2026-11-30",
      months: ["2026-11"],
      previous: { from: "2026-10-01", to: "2026-10-31", months: ["2026-10"] },
    });
    expect(periodRange("last-30", TODAY)).toEqual({
      period: "last-30",
      from: "2026-11-04",
      to: TODAY,
      months: ["2026-11", "2026-12"],
      previous: { from: "2026-10-05", to: "2026-11-03", months: ["2026-10", "2026-11"] },
    });
    expect(periodRange("last-year", TODAY)).toMatchObject({
      from: "2025-01-01",
      to: "2025-12-31",
      previous: { from: "2024-01-01", to: "2024-12-31" },
    });
    expect(periodRange("last-year", TODAY).months).toHaveLength(12);
    // Unknown or custom without days: this month.
    expect(periodRange("custom", TODAY)).toMatchObject({ period: "month", from: "2026-12-01", to: TODAY });
  });

  it("takes any two days, in order, never past today, compared with as many days before", () => {
    expect(customRange("2026-11-10", "2026-11-19", TODAY)).toEqual({
      period: "custom",
      from: "2026-11-10",
      to: "2026-11-19",
      months: ["2026-11"],
      previous: { from: "2026-10-31", to: "2026-11-09", months: ["2026-10", "2026-11"] },
    });
    // Back to front, and running into next year: put in order, cut at today.
    expect(customRange("2027-02-01", "2026-11-20", TODAY)).toMatchObject({ from: "2026-11-20", to: TODAY });
    // Further back than any farm's records: from ten years ago.
    expect(customRange("1990-01-01", "2026-01-31", TODAY).from).toBe("2016-01-01");
  });

  it("reads the period from the address, falling back when the days aren't days", () => {
    expect(readRange({ period: "last-30" }, TODAY).from).toBe("2026-11-04");
    expect(readRange(new URLSearchParams("period=custom&from=2026-11-01&to=2026-11-15"), TODAY)).toMatchObject({
      period: "custom",
      from: "2026-11-01",
      to: "2026-11-15",
    });
    expect(readRange({ period: ["custom"], from: ["2026-11-01"], to: ["2026-11-02"] }, TODAY).to).toBe("2026-11-02");
    expect(readRange({ period: "custom", from: "yesterday", to: "2026-11-02" }, TODAY).period).toBe("6m");
    expect(readRange({ period: "custom", from: "2026-13-45", to: "2026-11-02" }, TODAY, "month").period).toBe("month");
    expect(readRange({}, TODAY).period).toBe("6m");
  });
});

describe("months in a period", () => {
  const period = customRange("2026-10-20", "2026-12-02", TODAY);

  it("lists the months a range touches, and counts a part month's days only", () => {
    expect(monthsOf(period)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(monthIn(period, "2026-10")).toEqual({ from: "2026-10-20", to: "2026-10-31" });
    expect(monthIn(period, "2026-11")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(monthIn(period, "2026-12")).toEqual({ from: "2026-12-01", to: "2026-12-02" });
    expect(monthIn({ from: "2024-02-10", to: "2024-03-01" }, "2024-02")).toEqual({
      from: "2024-02-10",
      to: "2024-02-29",
    });
  });

  it("widens to whole months for money, a part month compared with the same part", () => {
    expect(wholeMonths(period, TODAY)).toMatchObject({
      from: "2026-10-01",
      to: TODAY,
      previous: { from: "2026-07-01", to: "2026-09-03", months: ["2026-07", "2026-08", "2026-09"] },
    });
    // Whole past months stay as they are, compared with whole months.
    expect(wholeMonths(periodRange("last-month", TODAY), TODAY)).toMatchObject({
      from: "2026-11-01",
      to: "2026-11-30",
      previous: { from: "2026-10-01", to: "2026-10-31" },
    });
    // The 31st against a 30-day month: its last day.
    expect(wholeMonths(periodRange("month", "2026-12-31"), "2026-12-31").previous.to).toBe("2026-11-30");
  });
});

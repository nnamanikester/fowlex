import { describe, expect, it } from "vitest";

import { delta, pointsDelta } from "./change";
import { periodRange, readPeriod } from "./period";
import { project } from "./projection";

describe("delta", () => {
  it("says how a number moved against the period before", () => {
    expect(delta(112, 100)).toEqual({ value: "+12%", direction: "up" });
    expect(delta(95.5, 100)).toEqual({ value: "-4.5%", direction: "down" });
    expect(delta(100.2, 100)).toEqual({ value: "0%", direction: "flat" });
    // From a loss to a smaller loss is up.
    expect(delta(-50, -100)).toEqual({ value: "+50%", direction: "up" });
    expect(delta(5, 0)).toBeNull();
    expect(delta(5, null)).toBeNull();
  });
});

describe("pointsDelta", () => {
  it("says how a percentage moved, in points", () => {
    expect(pointsDelta(21, 18)).toEqual({ value: "+3 pts", direction: "up" });
    expect(pointsDelta(12.24, 18)).toEqual({ value: "-5.8 pts", direction: "down" });
    expect(pointsDelta(18.04, 18)).toEqual({ value: "0 pts", direction: "flat" });
    expect(pointsDelta(null, 18)).toBeNull();
    expect(pointsDelta(5, null)).toBeNull();
  });
});

describe("periodRange", () => {
  it("covers its months up to today, against the same length before, to the same day", () => {
    expect(periodRange("3m", "2026-11-29")).toEqual({
      period: "3m",
      from: "2026-09-01",
      to: "2026-11-29",
      months: ["2026-09", "2026-10", "2026-11"],
      previous: { from: "2026-06-01", to: "2026-08-29", months: ["2026-06", "2026-07", "2026-08"] },
    });
    // A short month ends on its last day.
    expect(periodRange("month", "2026-03-31").previous).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
      months: ["2026-02"],
    });
    expect(periodRange("year", "2026-03-10").months).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(periodRange("12m", "2026-11-29").months).toHaveLength(12);
    expect(periodRange("6m", "2026-11-29").from).toBe("2026-06-01");
  });

  it("reads a period from the address", () => {
    expect(readPeriod("12m")).toBe("12m");
    expect(readPeriod("forever")).toBe("6m");
    expect(readPeriod(undefined, "month")).toBe("month");
  });
});

describe("project", () => {
  const history = ["2026-07", "2026-08", "2026-09"].map((month, i) => ({ month, value: (i + 1) * 100 }));
  it("carries a short history on as a line, joined to its last month", () => {
    const p = project(history, 2);
    expect(p).toMatchObject({ method: "line", lowConfidence: true });
    expect(p.points.map((x) => [x.month, x.actualKobo, x.forecastKobo])).toEqual([
      ["2026-07", 100, null],
      ["2026-08", 200, null],
      ["2026-09", 300, 300],
      ["2026-10", null, 400],
      ["2026-11", null, 500],
    ]);
  });

  it("never goes below nothing unless asked, and has nothing to say without history", () => {
    const falling = history.map((h, i) => ({ ...h, value: 300 - i * 200 }));
    expect(project(falling, 1).points.at(-1)!.forecastKobo).toBe(0);
    expect(project(falling, 1, false).points.at(-1)!.forecastKobo).toBe(-300);
    expect(project([], 3)).toEqual({ points: [], method: null, lowConfidence: false });
  });
});

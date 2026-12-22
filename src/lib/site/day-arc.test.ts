import { describe, expect, it } from "vitest";

import { arcPoint, ARC, ARC_PATH, DAY_MARKS, markAt } from "./day-arc";

describe("the day's sun path", () => {
  it("rises from sunrise on the left to its height at midday and sets on the right", () => {
    expect(arcPoint(0)).toEqual(ARC[0]);
    expect(arcPoint(1)).toEqual(ARC[3]);
    const noon = arcPoint(0.5);
    expect(noon.x).toBeCloseTo(500);
    expect(noon.y).toBeLessThan(ARC[0].y);
    expect(ARC_PATH.startsWith("M 30 158 C")).toBe(true);
  });

  it("marks each hour above its column, in order along the path", () => {
    expect(DAY_MARKS.map((m) => Math.round(m.x / 5) * 5)).toEqual([125, 375, 625, 875]);
    const along = DAY_MARKS.map((m) => m.progress);
    expect([...along].sort((a, b) => a - b)).toEqual(along);
    expect(along[0]).toBeGreaterThan(0);
    expect(along[3]).toBeLessThan(1);
    // The path is symmetric, so the hours sit symmetrically along it too.
    expect(along[0] + along[3]).toBeCloseTo(1, 2);
    expect(markAt(-10).progress).toBe(0);
  });
});

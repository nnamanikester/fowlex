import { describe, expect, it } from "vitest";

import { BEATS, crackAt, HATCH, HATCH_SECONDS, hatchAt, loopProgress } from "./hatch";

describe("the hatch by progress", () => {
  it("maps progress evenly onto the clip, and clamps it", () => {
    expect(HATCH_SECONDS).toBe(7);
    expect(hatchAt(0).time).toBe(0);
    expect(hatchAt(0.5).time).toBeCloseTo(3.5, 6);
    expect(hatchAt(1).time).toBe(7);
    expect(hatchAt(-1).progress).toBe(0);
    expect(hatchAt(2).progress).toBe(1);
    expect(hatchAt(Number.NaN).progress).toBe(0);
  });

  it("cracks in three bursts, one with each wobble, and never goes back", () => {
    expect(crackAt(0)).toBe(0);
    expect(crackAt(5)).toBe(0);
    expect(crackAt(15)).toBeCloseTo(0.34, 6);
    expect(crackAt(20)).toBeCloseTo(0.34, 6);
    expect(crackAt(31)).toBeCloseTo(0.68, 6);
    expect(crackAt(47)).toBe(1);
    expect(crackAt(HATCH.frames)).toBe(1);
    let last = 0;
    for (let f = 0; f <= HATCH.frames; f += 0.5) {
      expect(crackAt(f)).toBeGreaterThanOrEqual(last);
      last = crackAt(f);
    }
  });

  it("is whole before the release and broken after", () => {
    const release = BEATS.release / HATCH.frames;
    expect(hatchAt(release - 0.01).broken).toBe(false);
    expect(hatchAt(release + 0.01).broken).toBe(true);
    expect(hatchAt(release - 0.01).crack).toBe(1);
  });

  it("lets the dust in once the shell gives, and settles it at the end", () => {
    expect(hatchAt(0.2).motes).toBe(0);
    expect(hatchAt((BEATS.release + 20) / HATCH.frames).motes).toBeCloseTo(1, 6);
    expect(hatchAt(1).motes).toBeGreaterThan(0.4);
    expect(hatchAt(1).motes).toBeLessThan(1);
  });
});

describe("the idle loop", () => {
  it("plays the hatch, holds on the end, then starts again", () => {
    expect(loopProgress(0)).toBe(0);
    expect(loopProgress(3.5)).toBeCloseTo(0.5, 6);
    expect(loopProgress(8)).toBe(1);
    expect(loopProgress(9.5)).toBeCloseTo(0.5 / 7, 6);
  });
});

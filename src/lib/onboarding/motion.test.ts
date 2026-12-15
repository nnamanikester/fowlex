import { describe, expect, it } from "vitest";

import { countSteps, directionOf, enterClass, staggerDelay } from "./motion";

const ORDER = ["welcome", "name", "phone", "email"];

describe("onboarding motion", () => {
  it("moves forward or back by where the screens sit in the flow", () => {
    expect(directionOf("name", "phone", ORDER)).toBe("forward");
    expect(directionOf("email", "name", ORDER)).toBe("back");
    expect(directionOf(null, "name", ORDER)).toBe("none");
    expect(directionOf("name", "name", ORDER)).toBe("none");
    // A screen outside the order (paying first) counts as going on.
    expect(directionOf("name", "pay", ORDER)).toBe("forward");
  });

  it("slides in the direction of travel, and only fades for reduced motion", () => {
    expect(enterClass("forward", false)).toBe("ob-enter-forward");
    expect(enterClass("back", false)).toBe("ob-enter-back");
    expect(enterClass("none", false)).toBe("ob-enter-rise");
    for (const d of ["forward", "back", "none"] as const) expect(enterClass(d, true)).toBe("ob-fade");
  });

  it("staggers what arrives 40ms apart, capped, and not at all for reduced motion", () => {
    expect([0, 1, 2].map((i) => staggerDelay(i))).toEqual([0, 40, 80]);
    expect(staggerDelay(20)).toBe(320);
    expect(staggerDelay(3, true)).toBe(0);
  });

  it("counts money up, easing out, and always lands on the exact amount", () => {
    const steps = countSteps(10_162_437);
    expect(steps).toHaveLength(18);
    expect(steps.at(-1)).toBe(10_162_437);
    expect(steps.every((s, i) => i === 0 || s >= steps[i - 1])).toBe(true);
    // Most of the way there early: it slows as it arrives.
    expect(steps[8]).toBeGreaterThan(10_162_437 * 0.8);
    expect(countSteps(0)).toEqual([0]);
    expect(countSteps(5, 1)).toEqual([5]);
  });
});

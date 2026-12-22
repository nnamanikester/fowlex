import { describe, expect, it } from "vitest";

import { formatTick, MOTION, moves, tick } from "./motion";

describe("the site's motion rules", () => {
  it("moves only once the visit's level is known and is 1 or more", () => {
    expect(moves(0, true)).toBe(false);
    expect(moves(2, false)).toBe(false);
    expect([1, 2, 3].map((l) => moves(l as 1 | 2 | 3, true))).toEqual([true, true, true]);
  });

  it("ticks numbers toward their value, in steps, never past it", () => {
    expect(tick(0, 3000, 0)).toBe(0);
    expect(tick(0, 3000, 0.5)).toBe(1500);
    expect(tick(0, 3000, 2)).toBe(3000);
    expect(tick(3000, 2880, 0.5, 10)).toBe(2940);
  });

  it("writes numbers as the screens do", () => {
    expect(formatTick(2880)).toBe("2,880");
    expect(formatTick(64_000_000, "naira")).toBe("₦640,000");
    expect(formatTick(3.349, "kg")).toBe("3.35 kg");
    expect(formatTick(4, "pct")).toBe("4.0%");
  });

  it("keeps answers quick and arrivals calm", () => {
    expect(MOTION.fast).toBeLessThan(MOTION.calm);
    expect(MOTION.calm).toBeLessThan(0.35);
  });
});

describe("where the site's workbenches exist", () => {
  it("in development and previews, never in production", async () => {
    const { workbenchAllowed } = await import("./motion");
    expect(workbenchAllowed({ NODE_ENV: "development" })).toBe(true);
    expect(workbenchAllowed({ NODE_ENV: "production", VERCEL_ENV: "preview" })).toBe(true);
    expect(workbenchAllowed({ NODE_ENV: "production", VERCEL_ENV: "production" })).toBe(false);
    expect(workbenchAllowed({ NODE_ENV: "production" })).toBe(false);
  });
});

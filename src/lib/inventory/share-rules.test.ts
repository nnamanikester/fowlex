import { describe, expect, it } from "vitest";

import {
  BROODING_DAYS,
  daysCovered,
  intakeGrams,
  ruleOf,
  type ShareBatch,
  shareWeights,
  splitExactly,
} from "./share-rules";

const batch = (id: string, placedOn: string, alive = 1000, type: "broiler" | "layer" = "broiler"): ShareBatch => ({
  id,
  type,
  placedOn,
  ageAtPlacementDays: 0,
  alive: () => alive,
});

describe("sharing a count's use", () => {
  it("shares feed by intake, charcoal by brooding, the rest by bird-days", () => {
    expect(ruleOf({ category: "feed", name: "Starter feed" })).toBe("intake");
    expect(ruleOf({ category: "fuel", name: "Charcoal" })).toBe("brooding");
    expect(ruleOf({ category: "fuel", name: "Diesel" })).toBe("bird-days");
    expect(ruleOf({ category: "litter", name: "Wood shavings" })).toBe("bird-days");
  });

  it("knows a bird eats more as it grows, and a laying hen's steady day", () => {
    expect(intakeGrams("broiler", 3)).toBeLessThan(intakeGrams("broiler", 33));
    expect(intakeGrams("broiler", 33)).toBeGreaterThan(150);
    expect(intakeGrams("broiler", 60)).toBeGreaterThan(200);
    expect(intakeGrams("layer", 300)).toBe(115);
    expect(intakeGrams("layer", 0)).toBe(10);
  });

  it("covers the days since the last count, or the count's own day", () => {
    expect(daysCovered("2026-11-19", "2026-11-22")).toEqual(["2026-11-20", "2026-11-21", "2026-11-22"]);
    expect(daysCovered(null, "2026-11-22")).toEqual(["2026-11-22"]);
    expect(daysCovered("2026-11-22", "2026-11-22")).toEqual(["2026-11-22"]);
  });

  it("weighs a week-5 batch far above week-1 chicks for feed, and charcoal only to the brooding", () => {
    const days = daysCovered("2026-11-19", "2026-11-26");
    const young = batch("young", "2026-11-20");
    const old = batch("old", "2026-10-22");
    const feed = shareWeights("intake", [young, old], days);
    expect(feed.get("old")! / feed.get("young")!).toBeGreaterThan(5);
    const charcoal = shareWeights("brooding", [young, old], days);
    expect(charcoal.get("old")).toBe(0);
    expect(charcoal.get("young")).toBe(7000);
    // No batch brooding: bird-days.
    expect(shareWeights("brooding", [old], days).get("old")).toBe(7000);
    // Birds not yet placed count nothing.
    expect(shareWeights("bird-days", [batch("later", "2026-11-24")], days).get("later")).toBe(3000);
    expect(BROODING_DAYS).toBe(21);
  });

  it("splits exactly, to the thousandth, and shares nothing with no weight", () => {
    const split = splitExactly(
      10,
      new Map([
        ["a", 1],
        ["b", 1],
        ["c", 1],
      ]),
    );
    expect([...split.values()].reduce((n, q) => Math.round((n + q) * 1000) / 1000, 0)).toBe(10);
    expect(split.get("a")).toBe(3.334);
    expect(split.get("b")).toBe(3.333);
    expect(splitExactly(10, new Map([["a", 0]])).size).toBe(0);
    expect(splitExactly(0, new Map([["a", 1]])).size).toBe(0);
    expect([
      ...splitExactly(
        1,
        new Map([
          ["a", 1],
          ["b", 0],
        ]),
      ),
    ]).toEqual([["a", 1]]);
  });
});

import { describe, expect, it } from "vitest";

import { ease, fcrBy, HERO_CHICKS, heroAt, heroNumbers, mortalityBy, PHASES } from "./hero-story";
import { standardWeight } from "@/lib/batches/kpis";

describe("the hero's story, by scroll", () => {
  it("hatches the egg first, with the batch not yet started", () => {
    expect(heroAt(0)).toMatchObject({
      hatch: 0,
      pull: 0,
      day: 0,
      alive: HERO_CHICKS,
      feedKg: 0,
      mortalityPct: 0,
      screen: 0,
    });
    expect(heroAt(PHASES.hatchEnd / 2).hatch).toBeCloseTo(0.5);
    expect(heroAt(PHASES.hatchEnd).hatch).toBe(1);
  });

  it("then pulls back as the flock grows to day 42 on Ross 308's curve, numbers moving together", () => {
    const mid = heroAt((PHASES.hatchEnd + PHASES.growEnd) / 2);
    expect([21, 22]).toContain(mid.day); // halfway between day 1 and day 42
    expect(mid.pull).toBeCloseTo(0.5);
    expect(mid.weightKg).toBe(standardWeight(mid.day)! / 1000);
    const end = heroAt(PHASES.growEnd);
    expect(end).toMatchObject({ day: 42, weightKg: 3.349, mortalityPct: 4 });
    expect(end.alive).toBe(2880);
    expect(end.feedKg).toBe(Math.round((2880 * 3349 * 1.6) / 1000));
    // Every step forward: older, heavier, more fed, never more alive.
    let before = heroAt(PHASES.hatchEnd);
    for (let p = PHASES.hatchEnd; p <= PHASES.growEnd; p += 0.01) {
      const now = heroAt(p);
      expect(now.day).toBeGreaterThanOrEqual(before.day);
      expect(now.weightKg).toBeGreaterThanOrEqual(before.weightKg);
      expect(now.feedKg).toBeGreaterThanOrEqual(before.feedKg);
      expect(now.alive).toBeLessThanOrEqual(before.alive);
      before = now;
    }
  });

  it("ends on the real app's screen, and holds past the ends", () => {
    expect(heroAt(PHASES.screenStart).screen).toBe(0);
    expect(heroAt(PHASES.screenEnd).screen).toBe(1);
    expect(heroAt(2)).toEqual(heroAt(1));
    expect(heroAt(-1)).toEqual(heroAt(0));
  });

  it("writes the numbers as people read them", () => {
    expect(heroNumbers(heroAt(1))).toEqual({
      day: "Day 42",
      alive: "2,880",
      weight: "3.35 kg",
      feed: "15,432 kg",
      mortality: "4.0%",
    });
    expect(heroNumbers(heroAt(0)).day).toBe("Hatching");
  });

  it("uses curves that behave: deaths front-loaded to 4%, feed per kg rising to 1.6, a smooth ease", () => {
    expect(mortalityBy(0)).toBe(0);
    expect(mortalityBy(7)).toBeGreaterThan(0.02);
    expect(mortalityBy(42)).toBeCloseTo(0.04);
    expect(fcrBy(0)).toBe(1);
    expect(fcrBy(42)).toBeCloseTo(1.6);
    expect([ease(0), ease(0.5), ease(1)]).toEqual([0, 0.5, 1]);
  });
});

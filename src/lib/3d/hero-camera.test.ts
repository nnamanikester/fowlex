import { describe, expect, it } from "vitest";

import { birdScale, EGG_AT, heroCamera, heroStops, shadowReach } from "./hero-camera";
import { SHOTS } from "./shots";

describe("the hero's camera", () => {
  it("starts on the egg where it sits, passes through the house, and ends on the farm", () => {
    const [egg, inside, farm] = heroStops(16 / 9);
    expect(heroCamera(0, 16 / 9)).toEqual(egg);
    expect(egg.target).toEqual([
      SHOTS.egg.desktop.target[0] + EGG_AT[0],
      SHOTS.egg.desktop.target[1] + EGG_AT[1],
      SHOTS.egg.desktop.target[2] + EGG_AT[2],
    ]);
    expect(heroCamera(0.5, 16 / 9)).toEqual(inside);
    expect(heroCamera(1, 16 / 9)).toEqual(farm);
    expect(heroCamera(2, 16 / 9)).toEqual(farm);
    expect(heroCamera(-1, 16 / 9)).toEqual(egg);
    // Halfway to the house, halfway between.
    expect(heroCamera(0.25, 16 / 9).fov).toBeCloseTo((egg.fov + inside.fov) / 2);
  });

  it("frames the egg where it really stands", () => {
    const raised = heroCamera(0, 16 / 9, [EGG_AT[0], 0.2, EGG_AT[2]]);
    expect(raised.target[1]).toBeCloseTo(SHOTS.egg.desktop.target[1] + 0.2);
    expect(raised.position[0]).toBeCloseTo(SHOTS.egg.desktop.position[0] + EGG_AT[0]);
  });

  it("frames a phone held upright with its own stops", () => {
    expect(heroCamera(0, 9 / 19).fov).toBe(SHOTS.egg.phone.fov);
    expect(heroCamera(1, 9 / 19)).toEqual(SHOTS.hero.phone);
  });

  it("widens the shadow from the egg to the compound, and grows the birds with their weight", () => {
    expect(shadowReach(0)).toBeCloseTo(0.4);
    expect(shadowReach(1)).toBeCloseTo(70);
    expect(shadowReach(0.5)).toBeGreaterThan(0.4);
    expect(birdScale(3.349)).toBeCloseTo(1);
    expect(birdScale(0.044)).toBeCloseTo(Math.cbrt(0.044 / 3.349));
    expect(birdScale(0)).toBe(birdScale(0.044));
  });
});

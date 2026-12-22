import { describe, expect, it } from "vitest";

import { framingFor, horizonAt, PHONE_ASPECT, SHOT_NAMES, shotOf, SHOTS } from "./shots";

describe("the camera for each shot", () => {
  it("gives a phone held upright its own framing, and anything wider the desktop one", () => {
    expect(framingFor("hero", 390 / 844)).toBe(SHOTS.hero.phone);
    expect(framingFor("hero", 1440 / 900)).toBe(SHOTS.hero.desktop);
    expect(framingFor("inside", PHONE_ASPECT)).toBe(SHOTS.inside.desktop);
    expect(framingFor("inside", PHONE_ASPECT - 0.01)).toBe(SHOTS.inside.phone);
  });

  it("is a different camera on a phone, not the desktop one squeezed", () => {
    for (const shot of Object.values(SHOTS)) {
      expect(shot.phone).not.toEqual(shot.desktop);
      expect(shot.phone.fov).toBeGreaterThan(shot.desktop.fov);
    }
  });

  it("puts the hero's horizon in the top third on a phone", () => {
    const h = horizonAt(SHOTS.hero.phone);
    expect(h).toBeGreaterThan(0.05);
    expect(h).toBeLessThan(1 / 3);
  });
});

describe("where the horizon falls", () => {
  it("is mid-frame looking level, higher looking down, lower looking up", () => {
    const level = { position: [0, 2, 0], target: [0, 2, -10], fov: 50 } as const;
    expect(horizonAt(level)).toBeCloseTo(0.5, 6);
    expect(horizonAt({ ...level, target: [0, 0, -10] })).toBeLessThan(0.5);
    expect(horizonAt({ ...level, target: [0, 4, -10] })).toBeGreaterThan(0.5);
  });
});

describe("choosing a shot", () => {
  it("takes a known shot and falls back to the hero", () => {
    for (const name of SHOT_NAMES) expect(shotOf(name)).toBe(name);
    expect(shotOf("drone")).toBe("hero");
    expect(shotOf(undefined)).toBe("hero");
  });
});

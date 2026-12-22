import { describe, expect, it } from "vitest";

import { LOOKS, lookDevAllowed, moodOf, MOODS, sunDirection } from "./look";

const HEX = /^#[0-9a-f]{6}$/;

describe("the look recipe", () => {
  it("has every value for every time of day", () => {
    expect(Object.keys(LOOKS).sort()).toEqual([...MOODS].sort());
    for (const look of Object.values(LOOKS)) {
      for (const colour of [
        look.sun.color,
        look.fill.sky,
        look.fill.ground,
        look.sky.top,
        look.sky.horizon,
        look.fog.color,
        look.lamps.color,
      ])
        expect(colour).toMatch(HEX);
      expect(look.fog.near).toBeLessThan(look.fog.far);
      expect(look.exposure).toBeGreaterThan(0);
    }
  });

  it("blooms highlights only, and lights the lamps only at night", () => {
    for (const mood of MOODS) {
      expect(LOOKS[mood].bloom.threshold).toBeGreaterThanOrEqual(0.7);
      expect(LOOKS[mood].lamps.on).toBe(mood === "night");
    }
  });

  it("keeps the sun low at dawn and golden hour and high at noon", () => {
    expect(LOOKS.dawn.sun.elevation).toBeLessThan(20);
    expect(LOOKS.golden.sun.elevation).toBeLessThan(20);
    expect(LOOKS.noon.sun.elevation).toBeGreaterThan(60);
  });
});

describe("the sun's direction", () => {
  it("points at the horizon or straight up", () => {
    expect(sunDirection(0, 0)).toEqual([1, 0, -0]);
    expect(sunDirection(90, 0)[1]).toBe(1);
    expect(sunDirection(0, 90)).toEqual([0, 0, -1]);
  });

  it("is a unit vector", () => {
    const [x, y, z] = sunDirection(13, 120);
    expect(Math.hypot(x, y, z)).toBeCloseTo(1, 5);
  });
});

describe("choosing a mood", () => {
  it("takes a known mood and falls back to golden hour", () => {
    expect(moodOf("night")).toBe("night");
    expect(moodOf("sunset")).toBe("golden");
    expect(moodOf(null)).toBe("golden");
  });
});

describe("where the look-dev page exists", () => {
  it("in development and previews", () => {
    expect(lookDevAllowed({ NODE_ENV: "development" })).toBe(true);
    expect(lookDevAllowed({ NODE_ENV: "production", VERCEL_ENV: "preview" })).toBe(true);
  });

  it("never in production, on Vercel or a plain production build", () => {
    expect(lookDevAllowed({ NODE_ENV: "production", VERCEL_ENV: "production" })).toBe(false);
    expect(lookDevAllowed({ NODE_ENV: "production" })).toBe(false);
  });
});

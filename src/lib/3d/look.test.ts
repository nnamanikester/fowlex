import { describe, expect, it } from "vitest";

import { LOOKS, lookDevAllowed, mixHex, mixLook, moodOf, MOODS, sunDirection } from "./look";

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

describe("moving between moods", () => {
  it("mixes colours channel by channel", () => {
    expect(mixHex("#000000", "#ffffff", 0)).toBe("#000000");
    expect(mixHex("#000000", "#ffffff", 1)).toBe("#ffffff");
    expect(mixHex("#000000", "#ff8040", 0.5)).toBe("#804020");
  });

  it("is each mood at its ends and between them on the way", () => {
    expect(mixLook(LOOKS.dawn, LOOKS.noon, 0)).toEqual(LOOKS.dawn);
    const noon = mixLook(LOOKS.dawn, LOOKS.noon, 1);
    expect({ ...noon, lamps: LOOKS.noon.lamps }).toEqual(LOOKS.noon);
    const mid = mixLook(LOOKS.dawn, LOOKS.noon, 0.5);
    expect(mid.sun.elevation).toBeCloseTo((LOOKS.dawn.sun.elevation + LOOKS.noon.sun.elevation) / 2);
    expect(mid.exposure).toBeCloseTo((LOOKS.dawn.exposure + LOOKS.noon.exposure) / 2);
    expect(mixLook(LOOKS.dawn, LOOKS.noon, 2)).toEqual(noon);
  });

  it("swings the sun the shorter way round, and fades the lamps up toward night", () => {
    // golden (−150°) to night (60°): 150° back the other way, not 210° forward.
    expect(mixLook(LOOKS.golden, LOOKS.night, 0.5).sun.azimuth).toBeCloseTo(-150 - 75);
    expect(mixLook(LOOKS.golden, LOOKS.night, 0).lamps).toMatchObject({ on: false, intensity: 0 });
    expect(mixLook(LOOKS.golden, LOOKS.night, 0.5).lamps).toMatchObject({ on: true, intensity: 4.5 });
    expect(mixLook(LOOKS.golden, LOOKS.night, 1).lamps).toMatchObject({ on: true, intensity: 9 });
  });
});

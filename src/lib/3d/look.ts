// The site's lighting and post recipe (9.9b, docs/marketing-3d.md "Look"), one set of exact values per
// time of day. The look-dev page renders with it, and the scroll scenes (9.10–9.13) take it as it is.
// Colours are sRGB hex; angles in degrees; distances in metres (1 unit = 1 m, +y up as in glTF).

export type Mood = "dawn" | "noon" | "golden" | "night";
export const MOODS: Mood[] = ["dawn", "noon", "golden", "night"];

export type Look = {
  /** The key light: one warm sun (or the moon), casting soft shadows. */
  sun: { color: string; intensity: number; elevation: number; azimuth: number };
  /** Hemisphere fill: the sky's colour from above, the red earth's bounce from below. */
  fill: { sky: string; ground: string; intensity: number };
  /** The sky dome, top to horizon. */
  sky: { top: string; horizon: string };
  /** Distance fog in the haze's colour, so the savanna fades into the sky. */
  fog: { color: string; near: number; far: number };
  /** Exposure before AgX tone mapping. */
  exposure: number;
  /** Bloom on highlights only: nothing below the threshold glows. */
  bloom: { threshold: number; intensity: number; radius: number };
  /** The grade: a light curve on top of tone mapping. */
  grade: { saturation: number; contrast: number; brightness: number; vignette: number };
  /** The farm's lamps (bulbs in the houses, the office): on at night. */
  lamps: { on: boolean; color: string; intensity: number };
};

export const LOOKS: Record<Mood, Look> = {
  dawn: {
    sun: { color: "#f2b38a", intensity: 1.6, elevation: 9, azimuth: -60 },
    fill: { sky: "#c3d7df", ground: "#8e3b1f", intensity: 1.5 },
    sky: { top: "#9fb9c9", horizon: "#f2c9a8" },
    fog: { color: "#e6cdb8", near: 100, far: 340 },
    exposure: 1.0,
    bloom: { threshold: 0.9, intensity: 0.25, radius: 0.6 },
    grade: { saturation: 0.04, contrast: 0.05, brightness: 0, vignette: 0.25 },
    lamps: { on: false, color: "#ffd27a", intensity: 0 },
  },
  noon: {
    sun: { color: "#fff6e8", intensity: 3.0, elevation: 72, azimuth: -30 },
    fill: { sky: "#9cc7de", ground: "#b5532b", intensity: 1.3 },
    sky: { top: "#6fa7cc", horizon: "#cfe3ec" },
    fog: { color: "#d6e2e6", near: 120, far: 380 },
    exposure: 0.95,
    bloom: { threshold: 0.95, intensity: 0.15, radius: 0.5 },
    grade: { saturation: 0.02, contrast: 0.06, brightness: 0, vignette: 0.2 },
    lamps: { on: false, color: "#ffd27a", intensity: 0 },
  },
  golden: {
    sun: { color: "#ffc07a", intensity: 3.4, elevation: 13, azimuth: -150 },
    fill: { sky: "#9fb6c8", ground: "#b5532b", intensity: 1.6 },
    sky: { top: "#7f9fb4", horizon: "#f6b77c" },
    fog: { color: "#eebd8c", near: 110, far: 360 },
    exposure: 1.05,
    bloom: { threshold: 0.88, intensity: 0.35, radius: 0.65 },
    grade: { saturation: 0.08, contrast: 0.07, brightness: 0.01, vignette: 0.28 },
    lamps: { on: false, color: "#ffd27a", intensity: 0 },
  },
  night: {
    sun: { color: "#9cb8d8", intensity: 0.35, elevation: 40, azimuth: 60 },
    fill: { sky: "#1e3642", ground: "#16303c", intensity: 0.45 },
    sky: { top: "#0a161c", horizon: "#16303c" },
    fog: { color: "#16303c", near: 40, far: 180 },
    exposure: 1.1,
    bloom: { threshold: 0.7, intensity: 0.6, radius: 0.7 },
    grade: { saturation: -0.05, contrast: 0.08, brightness: 0, vignette: 0.35 },
    lamps: { on: true, color: "#ffd27a", intensity: 9 },
  },
};

/** Where the sun is: a unit vector toward it, from elevation and azimuth (0° = +x, 90° = −z, glTF +y up). */
export function sunDirection(elevation: number, azimuth: number): [number, number, number] {
  const e = (elevation * Math.PI) / 180;
  const a = (azimuth * Math.PI) / 180;
  const round = (n: number) => Math.round(n * 1e6) / 1e6;
  return [round(Math.cos(e) * Math.cos(a)), round(Math.sin(e)), round(-Math.cos(e) * Math.sin(a))];
}

export function moodOf(value: string | null | undefined): Mood {
  return MOODS.includes(value as Mood) ? (value as Mood) : "golden";
}

/** The look-dev page is a workbench: it exists in development and previews, never in production. */
export function lookDevAllowed(env: Record<string, string | undefined>) {
  return env.VERCEL_ENV !== "production" && !(env.NODE_ENV === "production" && !env.VERCEL_ENV);
}

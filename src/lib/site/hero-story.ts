// Safe for the browser: data only.

import { standardWeight } from "@/lib/batches/kpis";

/** The batch the hero follows: as many chicks as a small house holds. */
export const HERO_CHICKS = 3000;

/**
 * Where the scroll's progress goes, over five screens of scroll: half to the hatch (each wobble, the
 * cap lifting, the pieces falling, the chick climbing out, hopping down and looking round), then the
 * pull back as the flock grows to day 42, then the app.
 */
export const PHASES = { hatchEnd: 0.5, growEnd: 0.86, screenStart: 0.88, screenEnd: 0.97 } as const;

export type HeroFrame = {
  /** The egg's hatch, 0 to 1 (hatchAt in src/lib/3d/hatch.ts). */
  hatch: number;
  /** The camera's pull back from the egg to the house, 0 to 1, eased. */
  pull: number;
  /** The batch's age in days: 0 while it hatches, then 1 to 42. */
  day: number;
  alive: number;
  /** Average weight, kg (Ross 308's standard, as the app's batch page compares against). */
  weightKg: number;
  /** Feed eaten so far by the flock, kg. */
  feedKg: number;
  /** Deaths so far over chicks placed, percent. */
  mortalityPct: number;
  /** How far the real app's batch screen has faded in over the scene, 0 to 1. */
  screen: number;
};

const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** Slow out, slow in: a camera that eases away and settles. */
export const ease = (t: number) => t * t * (3 - 2 * t);

/** Deaths so far, as a share: most in the first week, about 4% by day 42 (a well-run broiler house). */
export const mortalityBy = (day: number) =>
  day <= 0 ? 0 : (0.04 * (1 - Math.exp(-day / 9))) / (1 - Math.exp(-42 / 9));

/**
 * The feed conversion so far: about 1.0 kg of feed per kg of bird in the first week, rising to about
 * 1.6 by day 42 (Ross 308's targets are close to these).
 */
export const fcrBy = (day: number) => 1 + (0.6 * day) / 42;

/** Everything the hero shows at a scroll progress (0 to 1): the scene and the numbers beside it. */
export function heroAt(progress: number): HeroFrame {
  const p = clamp(progress);
  const hatch = clamp(p / PHASES.hatchEnd);
  const grow = clamp((p - PHASES.hatchEnd) / (PHASES.growEnd - PHASES.hatchEnd));
  const day = p < PHASES.hatchEnd ? 0 : Math.max(1, Math.round(1 + grow * 41));
  const alive = Math.round(HERO_CHICKS * (1 - mortalityBy(day)));
  const grams = standardWeight(day) ?? 44;
  return {
    hatch,
    pull: ease(grow),
    day,
    alive,
    weightKg: Math.round(grams) / 1000,
    feedKg: day === 0 ? 0 : Math.round((alive * grams * fcrBy(day)) / 1000),
    mortalityPct: Math.round(mortalityBy(day) * 1000) / 10,
    screen: clamp((p - PHASES.screenStart) / (PHASES.screenEnd - PHASES.screenStart)),
  };
}

/** The numbers as the hero writes them: "Day 42", "2,880", "3.35 kg", "14,512 kg", "4.0%". */
export function heroNumbers(f: HeroFrame) {
  return {
    day: f.day === 0 ? "Hatching" : `Day ${f.day}`,
    alive: f.alive.toLocaleString("en-NG"),
    weight: `${f.weightKg.toFixed(2)} kg`,
    feed: `${f.feedKg.toLocaleString("en-NG")} kg`,
    mortality: `${f.mortalityPct.toFixed(1)}%`,
  };
}

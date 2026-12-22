// Laying out and starting a flock (9.9b): where each bird stands, which clip it plays, and from when,
// so no two birds move together. Seeded, so the same page draws the same flock every time.
import { AnimationClip, type Object3D, PropertyBinding } from "three";

/** A small seeded random number generator (mulberry32): the same seed, the same numbers. */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Bounds = { minX: number; maxX: number; minZ: number; maxZ: number };
export type FlockBird = {
  x: number;
  z: number;
  heading: number;
  scale: number;
  clip: "Idle" | "Peck" | "Walk";
  offset: number;
  speed: number;
};

/** House A's floor, inside its walls (36 × 9 m on the origin, 0.9 m in from the long walls). */
export const HOUSE_A: Bounds = { minX: -17, maxX: 17, minZ: -3.6, maxZ: 3.6 };

/** `count` birds spread over `bounds`: mostly idling, some pecking, a few walking, each out of step. */
export function layFlock(count: number, bounds: Bounds = HOUSE_A, seed = 7): FlockBird[] {
  const rng = seeded(seed);
  return Array.from({ length: count }, (_, i) => ({
    x: bounds.minX + rng() * (bounds.maxX - bounds.minX),
    z: bounds.minZ + rng() * (bounds.maxZ - bounds.minZ),
    heading: rng() * Math.PI * 2,
    scale: 0.92 + rng() * 0.16,
    clip: i % 5 === 0 ? "Peck" : i % 7 === 0 ? "Walk" : "Idle",
    offset: rng() * 2,
    speed: 0.9 + rng() * 0.2,
  }));
}

type Action = { play(): unknown; time: number; setEffectiveTimeScale(scale: number): unknown };

/** Starts a bird's clip part-way through and at its own pace. */
export function startClip(action: Action, offset: number, speed: number) {
  action.play();
  action.time = offset;
  action.setEffectiveTimeScale(speed);
  return action;
}

/**
 * A clip with only the tracks that move `root`'s own nodes. birds.glb's clips carry all four rigs'
 * tracks, and three renames repeated bone names (Root, Root_1, …), so each rig keeps its own.
 */
export function clipFor(clip: AnimationClip, root: Object3D) {
  const names = new Set<string>();
  root.traverse((node) => names.add(node.name));
  const tracks = clip.tracks.filter((t) => names.has(PropertyBinding.parseTrackName(t.name).nodeName));
  return new AnimationClip(clip.name, clip.duration, tracks);
}

/** How a bird is drawn: 0 skinned and animated (LOD0), 1 a lighter instance that bobs (LOD1), 2 the lightest (LOD2). */
export type Tier = 0 | 1 | 2;
export type TierRules = { near: number; mid: number; maxNear: number };
/** Within 14 m a bird is animated (at most 48 of them, nearest first); within 32 m it bobs; beyond, it's LOD2. */
export const TIERS: TierRules = { near: 14, mid: 32, maxNear: 48 };

/** Each bird's tier from its distance to the camera, keeping the animated ones to the nearest `maxNear`. */
export function assignTiers(distances: number[], rules: TierRules = TIERS): Tier[] {
  const tiers: Tier[] = distances.map((d) => (d <= rules.near ? 0 : d <= rules.mid ? 1 : 2));
  const near = distances.map((d, i) => [d, i] as const).filter(([, i]) => tiers[i] === 0);
  if (near.length > rules.maxNear) {
    near.sort((a, b) => a[0] - b[0]);
    for (const [, i] of near.slice(rules.maxNear)) tiers[i] = 1;
  }
  return tiers;
}

export const CLIPS = ["Idle", "Peck", "Walk", "Flap"] as const;
export type ClipName = (typeof CLIPS)[number];
export function clipOf(value: string | null | undefined): ClipName {
  return CLIPS.includes(value as ClipName) ? (value as ClipName) : "Idle";
}

/** A middle-tier bird's cheap life: a little peck-bob on its own phase (height in metres, pitch in radians). */
export function bob(time: number, offset: number) {
  const t = (time + offset * 3.7) % 2.4;
  const peck = t < 0.5 ? Math.sin((t / 0.5) * Math.PI) : 0;
  return { lift: 0.006 * Math.sin((time + offset) * 3.1), pitch: 0.55 * peck };
}

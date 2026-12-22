// The hero's camera (9.11): from the egg on the litter, back through the house, out to the farm at
// golden hour, eased by the story's pull (src/lib/site/hero-story.ts). Positions in glTF space.

import { type Framing, framingFor, SHOTS } from "./shots";

/** Where the hero egg sits: on house A's litter, near its open side, in from the gable. */
export const EGG_AT = [9, 0.06, 1.6] as const;

const add = (f: Framing, [x, y, z]: readonly [number, number, number]): Framing => ({
  position: [f.position[0] + x, f.position[1] + y, f.position[2] + z],
  target: [f.target[0] + x, f.target[1] + y, f.target[2] + z],
  fov: f.fov,
});

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (a: Framing, b: Framing, t: number): Framing => ({
  position: [
    lerp(a.position[0], b.position[0], t),
    lerp(a.position[1], b.position[1], t),
    lerp(a.position[2], b.position[2], t),
  ],
  target: [lerp(a.target[0], b.target[0], t), lerp(a.target[1], b.target[1], t), lerp(a.target[2], b.target[2], t)],
  fov: lerp(a.fov, b.fov, t),
});

type Vec3 = readonly [number, number, number];

/** The three stops, for a screen of this shape: the egg (where it stands), inside the house, the farm. */
export function heroStops(aspect: number, eggAt: Vec3 = EGG_AT) {
  const phone = aspect < 0.8;
  const egg = add(phone ? SHOTS.egg.phone : SHOTS.egg.desktop, eggAt);
  return [egg, framingFor("inside", aspect), framingFor("hero", aspect)] as const;
}

/** The camera at a pull of 0 (the egg) to 1 (the farm): the first half to the house, the second out. */
export function heroCamera(pull: number, aspect: number, eggAt: Vec3 = EGG_AT): Framing {
  const [egg, inside, farm] = heroStops(aspect, eggAt);
  const t = Math.min(1, Math.max(0, pull));
  return t < 0.5 ? mix(egg, inside, t * 2) : mix(inside, farm, (t - 0.5) * 2);
}

/** Half the width the key light's shadow covers at this pull: tight on the egg, the whole compound at the end. */
export const shadowReach = (pull: number) => 0.4 * Math.pow(70 / 0.4, Math.min(1, Math.max(0, pull)));

/** A broiler's size against a grown one's, from its weight (size grows with the cube root of weight). */
export const birdScale = (weightKg: number) => Math.cbrt(Math.max(0.044, weightKg) / 3.349);

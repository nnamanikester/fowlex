// The camera for each shot, with a framing of its own for a phone held upright (not the desktop
// camera squeezed): the subject fills the frame, the horizon sits in the top third, and nothing that
// matters is cut off at 390 × 844. glTF space: +y up; Blender's (x, y, z) is (x, z, −y).

type Vec3 = readonly [number, number, number];
export type Framing = { position: Vec3; target: Vec3; fov: number };
export type ShotName = "hero" | "inside" | "yard" | "birds" | "egg";
export const SHOT_NAMES: ShotName[] = ["hero", "inside", "yard", "birds", "egg"];

export const SHOTS: Record<ShotName, { desktop: Framing; phone: Framing }> = {
  hero: {
    // Golden hour over house A's long side, the yard and the pickup; the savanna behind.
    desktop: { position: [22, 5.5, 19], target: [-6, 1.2, -3], fov: 40 },
    // Closer and lower, at the house's open side: the flock behind the mesh fills the frame's middle,
    // the long side recedes up the frame, the horizon in the top third.
    phone: { position: [16, 5, 11], target: [2, 0.6, 0], fov: 60 },
  },
  inside: {
    desktop: { position: [16.2, 1.4, 2], target: [-6, 0.6, -1], fov: 62 },
    phone: { position: [16.2, 1.5, 1.2], target: [-6, 0.3, -0.6], fov: 78 },
  },
  yard: {
    // High over the gate: the office, the yard, both houses, the store, the generator and the tank.
    desktop: { position: [-38, 16, 34], target: [-6, 0, -4], fov: 42 },
    phone: { position: [-30, 22, 30], target: [-10, 0, -2], fov: 62 },
  },
  birds: {
    // The birds' stage: the family on its disc, at a hen's eye height, a little above.
    desktop: { position: [0, 0.55, 1.9], target: [0, 0.2, 0], fov: 34 },
    phone: { position: [0, 0.75, 3.1], target: [0, 0.22, 0], fov: 40 },
  },
  egg: {
    // The hero egg, low on the litter: the egg left of centre, room on the right for the chick to land.
    desktop: { position: [0.09, 0.07, 0.27], target: [0.0, 0.03, 0.03], fov: 30 },
    phone: { position: [0.07, 0.1, 0.42], target: [0.026, 0.032, 0.03], fov: 38 },
  },
};

/** A shot name from a query string, or the hero. */
export function shotOf(value: string | null | undefined): ShotName {
  return SHOT_NAMES.includes(value as ShotName) ? (value as ShotName) : "hero";
}

/** Below this width ÷ height a screen is held upright and gets the phone framing. */
export const PHONE_ASPECT = 0.8;

export function framingFor(shot: ShotName, aspect: number): Framing {
  return aspect < PHONE_ASPECT ? SHOTS[shot].phone : SHOTS[shot].desktop;
}

/**
 * Where the horizon falls in the frame, 0 at the top and 1 at the bottom, for a camera at `framing`:
 * the height of the point straight ahead at infinity. Used to check the phone framings.
 */
export function horizonAt(framing: Framing) {
  const [px, py, pz] = framing.position;
  const [tx, ty, tz] = framing.target;
  const pitch = Math.atan2(ty - py, Math.hypot(tx - px, tz - pz)); // negative: looking down
  const half = ((framing.fov / 2) * Math.PI) / 180;
  return 0.5 + Math.tan(pitch) / (2 * Math.tan(half));
}

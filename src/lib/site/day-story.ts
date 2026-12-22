// Safe for the browser: data only.
//
// A day on the farm (9.12): the home page's four hours, each a place on the farm in its own light.
// The scene holds on each while its hour is read, then moves to the next, the light changing with it.

import { type Framing, PHONE_ASPECT, SHOTS } from "@/lib/3d/shots";
import { LOOKS, type Look, mixLook, type Mood } from "@/lib/3d/look";

export type DayStop = { hour: string; mood: Mood; desktop: Framing; phone: Framing };

/** In the order of the home page's DAY: 6:30, 11:00, 15:00, 20:00. */
export const DAY_STOPS: DayStop[] = [
  // Dawn in house A: the feeders and drinkers, where the farm hand logs the morning.
  { hour: "6:30", mood: "dawn", desktop: SHOTS.inside.desktop, phone: SHOTS.inside.phone },
  // Noon at the store: from its east side, the feed stacked on pallets by its door.
  {
    hour: "11:00",
    mood: "noon",
    desktop: { position: [-3, 2.6, -22.5], target: [-12.5, 0.6, -20.6], fov: 46 },
    phone: { position: [-4, 3.2, -23], target: [-12, 0.6, -20.6], fov: 64 },
  },
  // Late afternoon at the pickup on the yard, loading for a sale.
  {
    hour: "15:00",
    mood: "golden",
    desktop: { position: [-13.5, 2.6, 12.5], target: [-21, 0.8, 5], fov: 42 },
    phone: { position: [-15, 3.2, 13.5], target: [-21, 0.8, 5], fov: 60 },
  },
  // Night beside house A's open side, its lamps on over the flock: the day's numbers.
  {
    hour: "20:00",
    mood: "night",
    desktop: { position: [24, 2.8, 10], target: [0, 1.2, -1], fov: 48 },
    phone: { position: [18, 3.4, 9], target: [2, 0.8, -0.5], fov: 66 },
  },
];

/** How much of each hour's share of the scroll the camera holds still before moving on. */
export const HOLD = 0.55;

const ease = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Where the day is as the list of hours crosses the middle of the screen (0 as its top does, 1 as its
 * bottom does): each hour holds while its own step is in the middle, then moves on to the next.
 */
export function dayPhase(progress: number) {
  const n = DAY_STOPS.length;
  const span = Math.min(n - 1, Math.max(0, Math.min(1, Math.max(0, progress)) * n - 0.5));
  const index = Math.min(DAY_STOPS.length - 2, Math.floor(span));
  const within = span - index;
  const move = within <= HOLD ? 0 : ease((within - HOLD) / (1 - HOLD));
  const reading = move < 0.5 ? index : index + 1;
  return { index, move, reading: span >= n - 1 ? n - 1 : reading };
}

/**
 * The camera at a scroll progress: held on an hour's place, then moving to the next one, rising
 * over whatever lies between (a house's wall, the store's) at the middle of the move.
 */
export function dayCamera(progress: number, aspect: number): Framing {
  const { index, move } = dayPhase(progress);
  const pick = (s: DayStop) => (aspect < PHONE_ASPECT ? s.phone : s.desktop);
  const a = pick(DAY_STOPS[index]);
  const b = pick(DAY_STOPS[index + 1]);
  if (move === 0) return a;
  if (move === 1) return b;
  const lift = Math.sin(Math.PI * move) * 8;
  return {
    position: [
      lerp(a.position[0], b.position[0], move),
      lerp(a.position[1], b.position[1], move) + lift,
      lerp(a.position[2], b.position[2], move),
    ],
    target: [
      lerp(a.target[0], b.target[0], move),
      lerp(a.target[1], b.target[1], move),
      lerp(a.target[2], b.target[2], move),
    ],
    fov: lerp(a.fov, b.fov, move),
  };
}

/** The light at a scroll progress: an hour's mood, then mixing into the next one's as the camera moves. */
export function dayLook(progress: number): Look {
  const { index, move } = dayPhase(progress);
  return mixLook(LOOKS[DAY_STOPS[index].mood], LOOKS[DAY_STOPS[index + 1].mood], move);
}

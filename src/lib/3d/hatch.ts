// The hero egg's hatch, driven by one number (9.9b part D): progress 0-1, which 9.11 ties to scroll.
// Progress maps evenly onto the Hatch clip in egg.glb (scripts/3d/blender/egg.py: 24 fps, 168 frames),
// and decides how far the cracks have spread: in three bursts, one with each wobble.

export const HATCH = { fps: 24, frames: 168 } as const;
export const HATCH_SECONDS = HATCH.frames / HATCH.fps;

/** The clip's frames: three wobbles (each cracking further), the push, the break, the chick. */
export const BEATS = {
  wobbles: [
    [6, 15],
    [22, 31],
    [38, 47],
  ],
  push: [48, 62],
  release: 62,
  climb: [62, 96],
  hop: [96, 112],
  shake: [112, 130],
  look: [130, 168],
} as const;

/** How far the cracks reach at each wobble's end: a third, two thirds, all of it. */
const CRACK_STEPS = [0.34, 0.68, 1] as const;

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
const ease = (t: number) => {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
};

/** How far the cracks have spread (0-1, compared with each corner's _CRACKT) at a frame of the clip. */
export function crackAt(frame: number) {
  let reach = 0;
  BEATS.wobbles.forEach(([start, end], i) => {
    const from = i === 0 ? 0 : CRACK_STEPS[i - 1];
    if (frame >= start) reach = from + (CRACK_STEPS[i] - from) * ease((frame - start) / (end - start));
  });
  return reach;
}

/** Everything the scene sets from progress: the clip's time, the crack's reach, and which beat it's in. */
export function hatchAt(progress: number) {
  const p = Number.isFinite(progress) ? clamp01(progress) : 0;
  const frame = p * HATCH.frames;
  return {
    progress: p,
    frame,
    time: frame / HATCH.fps,
    crack: crackAt(frame),
    broken: frame >= BEATS.release,
    // the dust drifts in once the shell has given, and settles with the chick
    motes: clamp01((frame - BEATS.release) / 20) * (1 - 0.5 * clamp01((frame - BEATS.look[0]) / 30)),
  };
}

/** Progress for an idle loop: the hatch plays through, holds on the chick looking round, then again. */
export function loopProgress(seconds: number, hold = 2) {
  const t = seconds % (HATCH_SECONDS + hold);
  return clamp01(t / HATCH_SECONDS);
}

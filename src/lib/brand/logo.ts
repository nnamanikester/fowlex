import { toHex, toHsl, type Rgb } from "./colour";

/**
 * The colour a logo is mostly made of, from its pixels (RGBA, four bytes a pixel, as a canvas
 * gives them): the most common colourful one. Transparent pixels, near-white, near-black and
 * greys are passed over, since they're the paper and the outline, not the brand. Null when there's
 * nothing colourful in it (a black-and-white logo), so the form says so and offers the presets.
 */
export function dominantColour(pixels: ArrayLike<number>): string | null {
  // Similar colours counted together: 4 bits a channel, 4,096 buckets.
  const buckets = new Map<number, { n: number; sum: Rgb }>();
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const [r, g, b, a] = [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]];
    if (a < 128) continue;
    const [, s, l] = toHsl(toHex([r, g, b]));
    if (l > 0.92 || l < 0.08 || s < 0.18) continue;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key) ?? { n: 0, sum: [0, 0, 0] };
    bucket.n++;
    bucket.sum = [bucket.sum[0] + r, bucket.sum[1] + g, bucket.sum[2] + b];
    buckets.set(key, bucket);
  }
  let best: { n: number; sum: Rgb } | null = null;
  for (const bucket of buckets.values()) if (!best || bucket.n > best.n) best = bucket;
  if (!best) return null;
  const { n, sum } = best;
  return toHex([sum[0] / n, sum[1] / n, sum[2] / n]);
}

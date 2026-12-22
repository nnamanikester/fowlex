// Safe for the browser: data only.
//
// The example batch the site's vector screens follow (src/lib/site/kit-data.ts): how many chicks it
// starts with, how many die as it grows, and how much feed it takes for each kilogram of bird.

/** The batch the site follows: as many chicks as a small house holds. */
export const HERO_CHICKS = 3000;

/** Deaths so far, as a share: most in the first week, about 4% by day 42 (a well-run broiler house). */
export const mortalityBy = (day: number) =>
  day <= 0 ? 0 : (0.04 * (1 - Math.exp(-day / 9))) / (1 - Math.exp(-42 / 9));

/**
 * The feed conversion so far: about 1.0 kg of feed per kg of bird in the first week, rising to about
 * 1.6 by day 42 (Ross 308's targets are close to these).
 */
export const fcrBy = (day: number) => 1 + (0.6 * day) / 42;

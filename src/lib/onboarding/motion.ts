// Safe for the browser: no imports with side effects.

/**
 * How sign-up and setup move (the CSS is in globals.css, under "Onboarding motion"). Kept here so
 * the rules are plain and tested:
 *
 * - Space follows the story: going on slides the new screen in from the right, going back from the
 *   left, the first screen rises in place. Only transform and opacity move, on an ease-out curve
 *   (no linear motion), in under 350ms, and nothing waits for an animation: the new screen is there
 *   and answers at once, its entrance only paints over it.
 * - People who ask for less motion get none: a short cross-fade in place of every movement.
 */

export type Direction = "forward" | "back" | "none";

/** Which way the flow moved, from where the screens sit in its order. */
export function directionOf(from: string | null, to: string, order: readonly string[]): Direction {
  if (from === null || from === to) return "none";
  const a = order.indexOf(from);
  const b = order.indexOf(to);
  if (a < 0 || b < 0) return "forward";
  return b > a ? "forward" : "back";
}

/** The class a screen enters with: a slide that follows the direction, or a fade for reduced motion. */
export function enterClass(direction: Direction, reduced: boolean) {
  if (reduced) return "ob-fade";
  return direction === "forward" ? "ob-enter-forward" : direction === "back" ? "ob-enter-back" : "ob-enter-rise";
}

/** The delay of the n-th thing on a screen to arrive (the question first, then each answer): 40ms apart, capped. */
export const STAGGER_MS = 40;
export const staggerDelay = (index: number, reduced = false) => (reduced ? 0 : Math.min(index, 8) * STAGGER_MS);

/**
 * The steps a number takes counting up to `to` (the money on the charges screen): eased out, so it
 * slows as it arrives; the last step is always the exact amount.
 */
export function countSteps(to: number, steps = 18) {
  if (steps < 2 || to === 0) return [to];
  return Array.from({ length: steps }, (_, i) => {
    const t = (i + 1) / steps;
    return i === steps - 1 ? to : Math.round(to * (1 - Math.pow(1 - t, 3)));
  });
}

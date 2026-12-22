"use client";

// The moves every section is made of, each ending on what the markup shows. Add them to a timeline
// from useScrub or usePlay; `at` is where on the timeline they start (GSAP's position parameter).

import { formatTick, MOTION, type TickFormat } from "@/lib/site/motion";

type Tl = gsap.core.Timeline;
type At = gsap.Position | undefined;

/** Lines (SVG paths with `data-draw`) draw themselves, in order. */
export function draw(tl: Tl, root: Element, at?: At, duration: number = MOTION.scene) {
  const lines = root.querySelectorAll("[data-draw]");
  if (lines.length) tl.from(lines, { drawSVG: "0%", duration, ease: "none", stagger: MOTION.stagger }, at);
  return tl;
}

/** Parts (`data-rise`) rise into place and fade in, one after another. */
export function rise(tl: Tl, root: Element, at?: At, distance: number = 16) {
  const parts = root.querySelectorAll("[data-rise]");
  if (parts.length)
    tl.from(
      parts,
      { y: distance, autoAlpha: 0, duration: MOTION.calm, ease: MOTION.ease, stagger: MOTION.stagger },
      at,
    );
  return tl;
}

/**
 * Numbers (`data-tick`, with `data-from` and the finished value in `data-to`, written as
 * `data-format`) count to what the markup shows.
 */
export function count(tl: Tl, root: Element, at?: At, duration: number = MOTION.scene) {
  root.querySelectorAll<HTMLElement>("[data-tick]").forEach((el, i) => {
    const to = Number(el.dataset.to);
    const from = Number(el.dataset.from ?? 0);
    const format = (el.dataset.format ?? "int") as TickFormat;
    const value = { n: from };
    // Show where it starts at once: a scrubbed story opens on the "before" numbers, not the finished ones.
    el.textContent = formatTick(from, format);
    tl.to(
      value,
      {
        n: to,
        duration,
        ease: MOTION.ease,
        onUpdate: () => {
          el.textContent = formatTick(value.n, format);
        },
        onReverseComplete: () => {
          el.textContent = formatTick(from, format);
        },
      },
      i === 0 ? at : "<",
    );
  });
  return tl;
}

/** A press on a part (`data-press`): it sinks a little and comes back, as a finger would make it. */
export function press(tl: Tl, target: Element | null, at?: At) {
  if (target) tl.to(target, { scale: 0.94, duration: MOTION.fast, ease: MOTION.easeInOut, yoyo: true, repeat: 1 }, at);
  return tl;
}

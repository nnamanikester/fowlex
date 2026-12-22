"use client";

// Smooth scrolling for the site's scroll-drawn sections: Lenis on desktop only, driving GSAP's
// ScrollTrigger so scrubbed timelines stay in step.

/**
 * Lenis smooth scrolling, desktop only (a fine pointer, no reduced motion), driving GSAP's
 * ScrollTrigger so pinned scenes stay in step. Loaded only when the visit animates (level 1 or more). Returns how to stop.
 */
export async function startSmoothScroll(win: Window = window) {
  const desktop =
    win.matchMedia("(pointer: fine)").matches && !win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!desktop) return () => {};
  const [{ default: Lenis }, { gsap }, { ScrollTrigger }] = await Promise.all([
    import("lenis"),
    import("gsap"),
    import("gsap/ScrollTrigger"),
  ]);
  gsap.registerPlugin(ScrollTrigger);
  const lenis = new Lenis({ lerp: 0.12, smoothWheel: true });
  lenis.on("scroll", ScrollTrigger.update);
  const tick = (time: number) => lenis.raf(time * 1000);
  gsap.ticker.add(tick);
  gsap.ticker.lagSmoothing(0);
  return () => {
    gsap.ticker.remove(tick);
    lenis.destroy();
  };
}

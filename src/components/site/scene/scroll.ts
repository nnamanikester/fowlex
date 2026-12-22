"use client";

// Scroll for the site's scenes (9.10): how fast the page moves (scenes hold their frame when it's
// fast), Lenis smooth scrolling on desktop only, and scroll progress through refs, never React state.

type Listener = (speed: number) => void;
const listeners = new Set<Listener>();
let last = { y: 0, t: 0 };

/** Tells a listener the scroll speed (CSS px per second) as the page moves. Returns how to stop. */
export function onScrollSpeed(listener: Listener) {
  listeners.add(listener);
  if (listeners.size === 1 && typeof window !== "undefined")
    window.addEventListener("scroll", onScroll, { passive: true });
  return () => {
    listeners.delete(listener);
    if (!listeners.size && typeof window !== "undefined") window.removeEventListener("scroll", onScroll);
  };
}

/** One sample of the page's scroll: speed since the last, to every listener. */
export function sample(now = performance.now(), y = window.scrollY) {
  const dt = Math.max(1, now - last.t);
  const speed = last.t ? (Math.abs(y - last.y) / dt) * 1000 : 0;
  last = { y, t: now };
  listeners.forEach((l) => l(speed));
  return speed;
}

const onScroll = () => sample();

/** For tests: forget the last sample. */
export const resetScrollSpeed = () => {
  last = { y: 0, t: 0 };
};

/**
 * Lenis smooth scrolling, desktop only (a fine pointer, no reduced motion), driving GSAP's
 * ScrollTrigger so pinned scenes stay in step. Loaded only for levels 2 and 3. Returns how to stop.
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

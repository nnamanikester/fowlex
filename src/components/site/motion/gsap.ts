"use client";

// GSAP and the plugins the site uses, loaded on first need (never on a level-0 visit) and registered
// once: ScrollTrigger (scroll-scrubbed and in-view timelines), DrawSVG (lines that draw) and MotionPath
// (the day's sun along its arc). All free since GSAP 3.13; add another here only when a section uses it.

type Kit = {
  gsap: typeof import("gsap").gsap;
  ScrollTrigger: typeof import("gsap/ScrollTrigger").ScrollTrigger;
};

let loading: Promise<Kit> | null = null;

export function loadGsap(): Promise<Kit> {
  loading ??= Promise.all([
    import("gsap"),
    import("gsap/ScrollTrigger"),
    import("gsap/DrawSVGPlugin"),
    import("gsap/MotionPathPlugin"),
  ]).then(([{ gsap }, { ScrollTrigger }, { DrawSVGPlugin }, { MotionPathPlugin }]) => {
    gsap.registerPlugin(ScrollTrigger, DrawSVGPlugin, MotionPathPlugin);
    return { gsap, ScrollTrigger };
  });
  return loading;
}

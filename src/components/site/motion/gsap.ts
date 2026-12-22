"use client";

// GSAP and the plugins the site uses, loaded on first need (never on a level-0 visit) and registered
// once. All free since GSAP 3.13: ScrollTrigger, DrawSVG, MorphSVG, SplitText, Flip, MotionPath.

type Kit = {
  gsap: typeof import("gsap").gsap;
  ScrollTrigger: typeof import("gsap/ScrollTrigger").ScrollTrigger;
  Flip: typeof import("gsap/Flip").Flip;
  SplitText: typeof import("gsap/SplitText").SplitText;
};

let loading: Promise<Kit> | null = null;

export function loadGsap(): Promise<Kit> {
  loading ??= Promise.all([
    import("gsap"),
    import("gsap/ScrollTrigger"),
    import("gsap/DrawSVGPlugin"),
    import("gsap/MorphSVGPlugin"),
    import("gsap/SplitText"),
    import("gsap/Flip"),
    import("gsap/MotionPathPlugin"),
  ]).then(
    ([
      { gsap },
      { ScrollTrigger },
      { DrawSVGPlugin },
      { MorphSVGPlugin },
      { SplitText },
      { Flip },
      { MotionPathPlugin },
    ]) => {
      gsap.registerPlugin(ScrollTrigger, DrawSVGPlugin, MorphSVGPlugin, SplitText, Flip, MotionPathPlugin);
      return { gsap, ScrollTrigger, Flip, SplitText };
    },
  );
  return loading;
}

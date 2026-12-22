"use client";

import * as React from "react";

/**
 * A section's scroll progress, 0 to 1, as it passes (GSAP's ScrollTrigger), held in a ref the scene
 * reads each frame: scrolling never re-renders React. `pin` holds the section on screen for
 * `length` screens while the progress runs; `sticky` runs it over a tall section whose inside is
 * CSS-sticky (nothing inserted, so nothing shifts). Only scene modules use it, so GSAP loads with them.
 */
export function useScrollProgress(
  target: React.RefObject<HTMLElement | null>,
  { pin = false, length = 1.5, sticky = false }: { pin?: boolean; length?: number; sticky?: boolean } = {},
) {
  const progress = React.useRef(0);
  React.useEffect(() => {
    if (!target.current) return;
    let kill = () => {};
    let live = true;
    void Promise.all([import("gsap"), import("gsap/ScrollTrigger")]).then(([{ gsap }, { ScrollTrigger }]) => {
      if (!live || !target.current) return;
      gsap.registerPlugin(ScrollTrigger);
      const trigger = ScrollTrigger.create({
        trigger: target.current,
        // Pinned: from the top for `length` screens. Sticky (a tall section whose inside stays on screen):
        // from its top at the screen's top to its bottom at the screen's bottom. Else: across the screen.
        start: pin || sticky ? "top top" : "top bottom",
        end: pin ? `+=${length * 100}%` : sticky ? "bottom bottom" : "bottom top",
        pin,
        scrub: true,
        onUpdate: (self) => {
          progress.current = self.progress;
        },
      });
      kill = () => trigger.kill();
    });
    return () => {
      live = false;
      kill();
    };
  }, [target, pin, length, sticky]);
  return progress;
}

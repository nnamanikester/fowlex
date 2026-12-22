"use client";

import * as React from "react";

/**
 * A section's scroll progress, 0 to 1, as it passes (GSAP's ScrollTrigger), held in a ref the scene
 * reads each frame: scrolling never re-renders React. `pin` holds the section on screen for
 * `length` screens while the progress runs. Only scene modules use it, so GSAP loads with them.
 */
export function useScrollProgress(
  target: React.RefObject<HTMLElement | null>,
  { pin = false, length = 1.5 }: { pin?: boolean; length?: number } = {},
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
        start: pin ? "top top" : "top bottom",
        end: pin ? `+=${length * 100}%` : "bottom top",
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
  }, [target, pin, length]);
  return progress;
}

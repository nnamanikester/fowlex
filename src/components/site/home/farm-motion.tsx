"use client";

// Plays a farm card's drawing (remodel R6): once when the card comes into view, and again on hover or
// focus. Lines draw, then the parts (birds, eggs, houses) pop in one after another; the chick climbs
// out of its egg. Level 0 shows the finished drawing.
import * as React from "react";

import { usePlay } from "@/components/site/motion";
import { draw } from "@/components/site/motion/tweens";
import { MOTION } from "@/lib/site/motion";

export function buildFarm(tl: gsap.core.Timeline, root: Element) {
  draw(tl, root, 0, 0.6);
  const pops = root.querySelectorAll("[data-pop]");
  if (pops.length)
    tl.from(
      pops,
      { scale: 0, transformOrigin: "50% 50%", duration: MOTION.calm, ease: "back.out(2)", stagger: 0.05 },
      0.35,
    );
  const hatch = root.querySelector("[data-hatch]");
  if (hatch) tl.from(hatch, { y: 26, autoAlpha: 0, duration: 0.5, ease: "back.out(1.6)" }, 0.55);
  return tl;
}

export function FarmMotion({ children }: { children: React.ReactNode }) {
  const root = React.useRef<HTMLDivElement>(null);
  const replay = usePlay(root, buildFarm, { start: "top 85%" });
  return (
    <div ref={root} onPointerEnter={replay} onFocus={replay}>
      {children}
    </div>
  );
}

"use client";

// The plans in brief (remodel R6): the switch is two radio buttons and CSS, so it works with no
// script. With motion, choosing monthly or yearly rolls each price in from below, and the
// recommended plan lifts as the plans come into view.
import * as React from "react";

import { useMoves, usePlay } from "@/components/site/motion";
import { loadGsap } from "@/components/site/motion/gsap";
import { MOTION } from "@/lib/site/motion";

/** The recommended plan rises from the row into its lifted place. */
export function buildLift(tl: gsap.core.Timeline, root: Element) {
  const lifted = root.querySelector("[data-recommended]");
  if (lifted)
    tl.from(
      lifted,
      { y: 0, boxShadow: "0 0 0 0 rgba(14,33,42,0)", duration: 0.5, ease: MOTION.ease, clearProps: "boxShadow" },
      0.2,
    );
  return tl;
}

/** The prices now showing roll up into place, one after another. */
export function rollPrices(gsap: typeof import("gsap").gsap, root: Element, interval: string) {
  const prices = root.querySelectorAll(`.s-when-${interval} [data-price]`);
  if (prices.length)
    gsap.from(prices, {
      yPercent: 60,
      autoAlpha: 0,
      duration: MOTION.calm,
      ease: MOTION.ease,
      stagger: MOTION.stagger,
    });
}

export function TeaserMotion({ children }: { children: React.ReactNode }) {
  const root = React.useRef<HTMLDivElement>(null);
  const animate = useMoves();
  usePlay(root, buildLift, { start: "top 80%" });
  React.useEffect(() => {
    const el = root.current;
    if (!animate || !el) return;
    let gsap: typeof import("gsap").gsap | null = null;
    void loadGsap().then((kit) => {
      gsap = kit.gsap;
    });
    const onChange = (e: Event) => {
      const input = e.target as HTMLInputElement;
      if (gsap && input.name === "teaser-interval" && input.checked) rollPrices(gsap, el, input.value);
    };
    el.addEventListener("change", onChange);
    return () => el.removeEventListener("change", onChange);
  }, [animate]);
  return (
    <div ref={root} className="s-teaser-body">
      {children}
    </div>
  );
}

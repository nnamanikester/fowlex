"use client";

// Plays the hero (R2), scrubbed by scroll. On a wide screen the hero section is tall with a sticky
// inside that holds the art; on a phone or tablet the story runs while the art scrolls through the
// screen. Nothing moves, and GSAP never loads, on a level-0 visit: the art is already finished.
import * as React from "react";

import { useMoves } from "@/components/site/motion";
import { loadGsap } from "@/components/site/motion/gsap";
import { count, press } from "@/components/site/motion/tweens";
import { MOTION } from "@/lib/site/motion";

/** The story's beats on one timeline, in story units (about seconds when played). */
export function buildHero(tl: gsap.core.Timeline, root: Element) {
  const q = (s: string) => root.querySelector<HTMLElement>(s);
  const deaths = q('[data-layer="deaths"]');
  const bags = q('[data-layer="bags"]');
  const saved = q('[data-layer="saved"]');
  // The phone: how many died, then how many bags, then saved. Each layer's state is set at the start,
  // so scrubbing back to the top always shows the first question.
  if (deaths) tl.set(deaths, { autoAlpha: 1, immediateRender: true }, 0);
  if (bags) tl.set(bags, { autoAlpha: 0, x: 24, immediateRender: true }, 0);
  if (saved) tl.set(saved, { autoAlpha: 0, y: 16, immediateRender: true }, 0);
  if (deaths) {
    count(tl, deaths, 0.4, 1.4);
    press(tl, deaths.querySelector("[data-press]"), 2.2);
    tl.to(deaths, { autoAlpha: 0, duration: 0.3 }, 2.6);
  }
  if (bags) {
    tl.to(bags, { autoAlpha: 1, x: 0, duration: 0.4, ease: MOTION.ease }, 2.7);
    count(tl, bags, 3.2, 1.4);
    press(tl, bags.querySelector("[data-press]"), 4.8);
    tl.to(bags, { autoAlpha: 0, duration: 0.3 }, 5.2);
  }
  if (saved) tl.to(saved, { autoAlpha: 1, y: 0, duration: 0.4, ease: MOTION.ease }, 5.3);
  // The line runs from the phone to the laptop.
  const start = q("[data-link-start]");
  if (start) tl.from(start, { scale: 0, transformOrigin: "50% 50%", duration: 0.3 }, 5.5);
  const link = q("[data-link]");
  if (link) tl.from(link, { drawSVG: "0%", duration: 1.2, ease: "power1.inOut" }, 5.6);
  const end = q("[data-link-end]");
  if (end) tl.from(end, { scale: 0, transformOrigin: "50% 50%", duration: 0.3 }, 6.7);
  // The laptop moves by the log: a toast, the figures, the chart.
  const toast = q("[data-toast]");
  if (toast) tl.from(toast, { autoAlpha: 0, y: -12, duration: 0.4, ease: MOTION.ease }, 6.9);
  const stats = q("[data-stats]");
  if (stats) count(tl, stats, 7.1, 1.4);
  // The income line redraws with today's sales; the costs stay drawn.
  const income = q("[data-chart] .vk-line-income");
  if (income) tl.from(income, { drawSVG: "0%", duration: 1.6, ease: "none" }, 7.3);
  return tl;
}

export function HeroMotion({ children }: { children: React.ReactNode }) {
  const root = React.useRef<HTMLDivElement>(null);
  const animate = useMoves();
  React.useEffect(() => {
    const el = root.current;
    const section = el?.closest("section");
    if (!animate || !el || !section) return;
    const wide = window.matchMedia("(min-width: 64rem)").matches;
    let undo = () => {};
    let live = true;
    void loadGsap().then(({ gsap }) => {
      if (!live) return;
      const ctx = gsap.context(() => {
        // Wide: the tall hero section's sticky inside holds the art while the section scrolls by.
        // Narrow: the art scrolls through the screen, and the story runs while it does.
        const tl = gsap.timeline({
          scrollTrigger: wide
            ? { trigger: section, start: "top top", end: "bottom bottom", scrub: 0.6 }
            : { trigger: el, start: "clamp(top 85%)", end: "bottom 25%", scrub: 0.6 },
        });
        buildHero(tl, el);
        // Hold the finished picture for the last stretch of scroll, so it's whole before the page moves on.
        tl.to({}, { duration: 1.2 });
      }, el);
      undo = () => ctx.revert();
    });
    return () => {
      live = false;
      undo();
    };
  }, [animate]);
  return (
    <div ref={root} className="h-stage">
      {children}
    </div>
  );
}

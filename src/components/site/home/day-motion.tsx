"use client";

// Plays the day (remodel R4), scrubbed by scroll: the sun rises along its path, the path draws behind
// it, and as it reaches each hour that hour's person and phone arrive and the phone's numbers count.
// After the last hour the sun sets and the stars come out. Level 0 shows the finished day.
import * as React from "react";

import { useScrub } from "@/components/site/motion";
import { count } from "@/components/site/motion/tweens";
import { DAY_MARKS } from "@/lib/site/day-arc";
import { MOTION } from "@/lib/site/motion";

/** How long the whole day is, in timeline units; each hour arrives when the sun reaches its mark. */
export const DAY_LENGTH = 4.4;

export function buildDay(tl: gsap.core.Timeline, root: Element) {
  const arc = root.querySelector("[data-arc]");
  const sun = root.querySelector("[data-sun]");
  const stars = root.querySelector("[data-stars]");
  const ease = "none";
  if (arc) tl.from(arc, { drawSVG: "0%", duration: DAY_LENGTH, ease }, 0);
  // The sun is drawn where it ends (set, at the path's end); scrubbing carries it from sunrise there.
  if (sun && arc) {
    const path = arc as SVGPathElement;
    tl.to(
      sun,
      { motionPath: { path, align: path, alignOrigin: [0.5, 0.5] }, duration: DAY_LENGTH, ease, immediateRender: true },
      0,
    );
  }
  if (stars) tl.from(stars, { autoAlpha: 0, duration: 0.5 }, DAY_LENGTH * DAY_MARKS[3].progress);
  root.querySelectorAll("[data-hour]").forEach((hour, i) => {
    const at = Math.max(0.05, DAY_LENGTH * DAY_MARKS[i].progress - 0.25);
    const who = hour.querySelector("[data-who]");
    const phone = hour.querySelector("[data-phone]");
    const text = hour.querySelectorAll("[data-text]");
    if (phone) tl.from(phone, { y: 32, autoAlpha: 0, duration: 0.45, ease: MOTION.ease }, at);
    if (who) tl.from(who, { x: -18, autoAlpha: 0, duration: 0.35, ease: MOTION.ease }, at + 0.1);
    if (text.length)
      tl.from(text, { y: 12, autoAlpha: 0, duration: 0.35, ease: MOTION.ease, stagger: 0.06 }, at + 0.15);
    count(tl, hour, at + 0.25, 0.5);
  });
  return tl;
}

export function DayMotion({ children }: { children: React.ReactNode }) {
  const root = React.useRef<HTMLDivElement>(null);
  useScrub(root, (tl, el) => buildDay(tl, el), { start: "top 75%", end: "bottom 70%" });
  return (
    <div ref={root} className="d-story">
      {children}
    </div>
  );
}

"use client";

import * as React from "react";

import { useSiteLevel } from "./level";

/** Smooth scrolling on desktop when the visit animates (Lenis with GSAP), loaded only then. */
export function SiteMotion() {
  const { level } = useSiteLevel();
  React.useEffect(() => {
    if (level < 1) return;
    let stop = () => {};
    let live = true;
    void import("./scroll").then(({ startSmoothScroll }) => startSmoothScroll().then((s) => (live ? (stop = s) : s())));
    return () => {
      live = false;
      stop();
    };
  }, [level]);
  return null;
}

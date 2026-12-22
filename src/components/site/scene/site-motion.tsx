"use client";

import * as React from "react";

import { useSiteLevel } from "./level";

/** Smooth scrolling for levels 2 and 3 on desktop (Lenis with GSAP), loaded only then. */
export function SiteMotion() {
  const { level } = useSiteLevel();
  React.useEffect(() => {
    if (level < 2) return;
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

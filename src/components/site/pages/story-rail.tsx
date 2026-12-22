"use client";

// The About page's story (remodel R8): a rail beside the text draws down as you read, and each
// paragraph comes up to full strength as the rail reaches its mark. Finished with no script.
import * as React from "react";

import { useScrub } from "@/components/site/motion";

export function buildStory(tl: gsap.core.Timeline, root: Element) {
  const rail = root.querySelector("[data-rail]");
  const paras = [...root.querySelectorAll(".s-story-text > p")];
  if (rail) tl.from(rail, { scaleY: 0, transformOrigin: "top", duration: paras.length, ease: "none" }, 0);
  paras.forEach((p, i) => tl.from(p, { opacity: 0.3, duration: 0.5, ease: "none" }, i));
  return tl;
}

export function StoryRail({ children }: { children: React.ReactNode }) {
  const root = React.useRef<HTMLDivElement>(null);
  useScrub(root, buildStory, { start: "top 70%", end: "bottom 60%" });
  return (
    <div ref={root} className="s-story-rail">
      <span className="s-rail" data-rail aria-hidden />
      {children}
    </div>
  );
}

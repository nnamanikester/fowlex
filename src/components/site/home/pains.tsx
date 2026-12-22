"use client";

// The farmer's problems (remodel R3): as each card scrolls in, a hand-drawn line strikes through the
// problem in their own words, it fades, and Fowlex's answer rises in with a tick. The markup is the
// finished state (struck, answered), so with no script or reduced motion it reads the same.
import { Check } from "lucide-react";
import * as React from "react";

import { usePlay } from "@/components/site/motion";
import { MOTION } from "@/lib/site/motion";

/** A strike like a pen's: two quick strokes that wander a little, drawn left to right. */
const STRIKE = "M3 17 C 50 13, 90 18, 140 14 S 230 10, 297 13 M 6 46 C 80 42, 150 45, 210 41 S 270 39, 292 40";

export function PainCard({ pain, fix }: { pain: string; fix: string }) {
  const root = React.useRef<HTMLLIElement>(null);
  usePlay(
    root,
    (tl, el) => {
      const quote = el.querySelector(".s-pain-quote");
      const strike = el.querySelector(".s-strike path");
      const answer = el.querySelector(".s-pain-fix");
      const tick = el.querySelector(".s-pain-tick");
      if (quote) tl.from(quote, { color: "var(--s-ink)", duration: MOTION.calm }, 0.55);
      if (strike) tl.from(strike, { drawSVG: "0%", duration: 0.55, ease: "power2.inOut" }, 0.15);
      if (tick) tl.from(tick, { scale: 0, rotate: -30, duration: MOTION.calm, ease: "back.out(2.5)" }, 0.75);
      if (answer) tl.from(answer, { y: 14, autoAlpha: 0, duration: MOTION.calm, ease: MOTION.ease }, 0.8);
    },
    { start: "top 78%" },
  );
  return (
    <li ref={root}>
      <p className="s-pain">
        <span className="s-pain-quote">&ldquo;{pain}&rdquo;</span>
        <svg className="s-strike" viewBox="0 0 300 60" preserveAspectRatio="none" aria-hidden>
          <path d={STRIKE} />
        </svg>
      </p>
      <p className="s-pain-fix">
        <span className="s-pain-tick" aria-hidden>
          <Check />
        </span>
        {fix}
      </p>
    </li>
  );
}

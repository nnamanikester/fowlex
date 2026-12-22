"use client";

// Security's withdrawal steps (remodel R8): every lock a withdrawal passes, drawn in order as the list
// comes into view, a line joining them and each step ticked as it's reached. Finished with no script.
import { Check } from "lucide-react";
import * as React from "react";

import { usePlay } from "@/components/site/motion";
import { MOTION } from "@/lib/site/motion";

export const WITHDRAW_STEPS = [
  { title: "Your PIN", body: "Six digits only you know, locked after five wrong tries." },
  { title: "A code by email", body: "Single use, for ten minutes." },
  { title: "Your own bank account", body: "Checked with the bank; a new one waits 48 hours, and every owner is told." },
  { title: "A second owner", body: "For large amounts, if you choose." },
  { title: "Sent", body: "Every owner gets an email that it left, and where it went." },
] as const;

export function buildWithdraw(tl: gsap.core.Timeline, root: Element) {
  const line = root.querySelector("[data-line]");
  const steps = [...root.querySelectorAll("[data-step]")];
  if (line) tl.from(line, { scaleY: 0, transformOrigin: "top", duration: steps.length * 0.35, ease: "none" }, 0);
  steps.forEach((step, i) => {
    const tick = step.querySelector("[data-tick-mark]");
    tl.from(step, { x: -10, autoAlpha: 0.2, duration: MOTION.calm, ease: MOTION.ease }, i * 0.35);
    if (tick) tl.from(tick, { scale: 0, duration: MOTION.calm, ease: "back.out(2.5)" }, i * 0.35 + 0.15);
  });
  return tl;
}

export function WithdrawSteps() {
  const root = React.useRef<HTMLOListElement>(null);
  const replay = usePlay(root, buildWithdraw, { start: "top 75%" });
  return (
    <ol ref={root} className="s-locks" aria-label="What every withdrawal passes, in order" onClick={replay}>
      <span className="s-locks-line" data-line aria-hidden />
      {WITHDRAW_STEPS.map((s) => (
        <li key={s.title} data-step>
          <span className="s-lock-tick" data-tick-mark aria-hidden>
            <Check />
          </span>
          <b>{s.title}</b>
          <span>{s.body}</span>
        </li>
      ))}
    </ol>
  );
}

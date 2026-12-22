"use client";

// Plays the tour (remodel R3): the open tab's screen plays its job when the tour comes into view, and
// a tab's screen plays again each time it's chosen. Tabs stay radio buttons that work without script.
import * as React from "react";

import { useMoves } from "@/components/site/motion";
import { loadGsap } from "@/components/site/motion/gsap";
import { count, draw, press, rise } from "@/components/site/motion/tweens";
import { MOTION } from "@/lib/site/motion";

/** One screen's moves: parts rise, numbers count, lines draw, the button is pressed, a card slides out. */
export function buildScreen(tl: gsap.core.Timeline, panel: Element) {
  rise(tl, panel, 0);
  count(tl, panel, 0.1);
  draw(tl, panel, 0.1);
  const gauge = panel.querySelector("[data-gauge]");
  if (gauge) tl.from(gauge, { scaleX: 1.07, duration: MOTION.scene, ease: MOTION.ease }, 0.1);
  press(tl, panel.querySelector(".t-art [data-press]"), 0.9);
  const slide = panel.querySelector("[data-slide]");
  if (slide) tl.from(slide, { x: -40, autoAlpha: 0, duration: MOTION.calm * 1.5, ease: MOTION.ease }, 1.1);
  return tl;
}

export function TourMotion({ children }: { children: React.ReactNode }) {
  const root = React.useRef<HTMLDivElement>(null);
  const animate = useMoves();
  React.useEffect(() => {
    const el = root.current;
    if (!animate || !el) return;
    let live = true;
    let current: gsap.core.Timeline | null = null;
    let cleanup = () => {};
    void loadGsap().then(({ gsap, ScrollTrigger }) => {
      if (!live) return;
      // Built fresh each time: a hidden panel has no size to measure until it's shown.
      const play = (slug: string) => {
        const panel = el.querySelector(`[data-tab="${slug}"]`);
        if (!panel) return;
        current?.progress(1).kill();
        current = buildScreen(gsap.timeline(), panel);
      };
      const checked = () => el.querySelector<HTMLInputElement>("input[name=tour]:checked")?.value;
      const trigger = ScrollTrigger.create({
        trigger: el,
        start: "top 70%",
        once: true,
        onEnter: () => {
          const slug = checked();
          if (slug) play(slug);
        },
      });
      const onChange = (e: Event) => {
        const input = e.target as HTMLInputElement;
        if (input.name === "tour" && input.checked) play(input.value);
      };
      el.addEventListener("change", onChange);
      cleanup = () => {
        el.removeEventListener("change", onChange);
        trigger.kill();
        current?.progress(1).kill();
      };
    });
    return () => {
      live = false;
      cleanup();
    };
  }, [animate]);
  return (
    <div ref={root} className="s-tabs">
      {children}
    </div>
  );
}

"use client";

import * as React from "react";

import { loadGsap } from "./gsap";
import { useSiteLevel } from "@/components/site/scene/level";
import { moves } from "@/lib/site/motion";

type Gsap = Awaited<ReturnType<typeof loadGsap>>;
/** Builds a timeline for `root`: add tweens that come *from* a start state to what the markup shows. */
export type Build = (tl: gsap.core.Timeline, root: HTMLElement, kit: Gsap) => void;

/** Whether this visit animates (level 1 or more, once the browser has been read). */
export function useMoves() {
  const { level, ready } = useSiteLevel();
  return moves(level, ready);
}

/**
 * A timeline scrubbed by scroll across `root`: from when its top reaches `start` to when its bottom
 * reaches `end` (ScrollTrigger's words). Nothing loads or changes on a visit that doesn't animate.
 */
export function useScrub(
  root: React.RefObject<HTMLElement | null>,
  build: Build,
  { start = "top 80%", end = "bottom 60%" }: { start?: string; end?: string } = {},
) {
  const animate = useMoves();
  const made = React.useRef(build);
  React.useEffect(() => {
    made.current = build;
  });
  React.useEffect(() => {
    const el = root.current;
    if (!animate || !el) return;
    let undo = () => {};
    let live = true;
    void loadGsap().then((kit) => {
      if (!live) return;
      const ctx = kit.gsap.context(() => {
        const tl = kit.gsap.timeline({ scrollTrigger: { trigger: el, start, end, scrub: 0.6 } });
        made.current(tl, el, kit);
      }, el);
      undo = () => ctx.revert();
    });
    return () => {
      live = false;
      undo();
    };
  }, [animate, root, start, end]);
}

/**
 * A short timeline played once when `root` comes into view, and again whenever `replay()` is called
 * (a tap on a tab). Returns `replay`.
 */
export function usePlay(root: React.RefObject<HTMLElement | null>, build: Build, { start = "top 75%" } = {}) {
  const animate = useMoves();
  const made = React.useRef(build);
  const timeline = React.useRef<gsap.core.Timeline | null>(null);
  React.useEffect(() => {
    made.current = build;
  });
  React.useEffect(() => {
    const el = root.current;
    if (!animate || !el) return;
    let undo = () => {};
    let live = true;
    void loadGsap().then((kit) => {
      if (!live) return;
      const ctx = kit.gsap.context(() => {
        const tl = kit.gsap.timeline({ paused: true });
        made.current(tl, el, kit);
        timeline.current = tl;
        kit.ScrollTrigger.create({ trigger: el, start, once: true, onEnter: () => tl.play(0) });
      }, el);
      undo = () => {
        timeline.current = null;
        ctx.revert();
      };
    });
    return () => {
      live = false;
      undo();
    };
  }, [animate, root, start]);
  return React.useCallback(() => timeline.current?.play(0), []);
}

"use client";

import * as React from "react";

import { countSteps, type Direction, directionOf } from "@/lib/onboarding/motion";
import { cn } from "@/lib/utils";

/**
 * The moving parts of sign-up and setup (the rules are in src/lib/onboarding/motion.ts, the CSS in
 * globals.css). Everything here only paints: nothing waits for it, and people who ask for less
 * motion get the end state at once.
 */

/** Whether the person asks for less motion, read now (false where it can't be known). */
export const prefersLessMotion = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Whether the person asked for less motion (their system setting), kept up to date. */
export function useReducedMotion() {
  return React.useSyncExternalStore(
    (change) => {
      const query = window.matchMedia?.("(prefers-reduced-motion: reduce)");
      query?.addEventListener?.("change", change);
      return () => query?.removeEventListener?.("change", change);
    },
    () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

/** Which way the flow last moved, worked out as the screen changes (forward, back, or the first). */
export function useDirection(screen: string | null, order: readonly string[]): Direction {
  const [state, setState] = React.useState<{ screen: string | null; direction: Direction }>({
    screen,
    direction: "none",
  });
  // Derived while rendering, so the new screen enters the right way on its first frame.
  if (state.screen !== screen) {
    const direction = directionOf(state.screen, screen ?? "", order);
    setState({ screen, direction });
    return direction;
  }
  return state.direction;
}

/** The direction a screen enters from, for the Screen inside the frame. */
export const DirectionContext = React.createContext<Direction>("none");

/**
 * Its children arriving one after another, 40ms apart, after the question: the answers of a screen.
 * Each keeps its place from the start (only its paint moves), so nothing shifts as they arrive.
 */
export function Stagger({
  children,
  from = 3,
  className,
  as: Tag = "div",
  ...props
}: {
  children: React.ReactNode;
  /** Whose turn the first child is (the question takes 0 to 2). */
  from?: number;
  className?: string;
  as?: "div" | "ul" | "ol";
} & React.HTMLAttributes<HTMLElement>) {
  const items = React.Children.toArray(children).filter(Boolean);
  const Item = Tag === "div" ? "div" : "li";
  return (
    <Tag className={className} {...props}>
      {items.map((child, i) => (
        <Item
          key={React.isValidElement(child) && child.key != null ? child.key : i}
          className="ob-item"
          style={{ "--ob-i": from + i } as React.CSSProperties}
        >
          {child}
        </Item>
      ))}
    </Tag>
  );
}

/** A tick that draws itself in when it appears. */
export function DrawnTick({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={3}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path className="ob-tick" d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

/**
 * A number whose digits roll up when it changes (a count of houses, of items in the store): only
 * the digits that changed move. Screen readers read the number, not the digits.
 */
export function RollingNumber({ value, className }: { value: number; className?: string }) {
  const text = value.toLocaleString("en-NG");
  return (
    <span className={cn("num inline-flex overflow-hidden", className)} aria-label={text}>
      {[...text].map((ch, i) => (
        // Keyed by its place from the right and the digit: a changed digit remounts, and rolls.
        <span key={`${text.length - i}-${ch}`} aria-hidden className="ob-roll">
          {ch}
        </span>
      ))}
    </span>
  );
}

/**
 * Money counting up to its amount the first time it's shown (the charges example), easing out so
 * it settles calmly. Reduced motion, or a server render: the amount at once. Read out once, whole.
 */
export function CountUp({
  to,
  format,
  durationMs = 900,
}: {
  to: number;
  format: (n: number) => string;
  durationMs?: number;
}) {
  const reduced = useReducedMotion();
  // It starts from nothing, unless the person asked for less motion: then the amount, at once.
  const [shown, setShown] = React.useState(() => (prefersLessMotion() ? to : 0));
  React.useEffect(() => {
    if (reduced) return;
    const steps = countSteps(to);
    let frame = 0;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      // A frame's time can be a touch before the start: never before the first step.
      frame = Math.max(0, Math.min(steps.length - 1, Math.floor(((now - start) / durationMs) * steps.length)));
      setShown(steps[frame]);
      if (frame < steps.length - 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, reduced, durationMs]);
  return (
    <span className="num" aria-label={format(to)}>
      <span aria-hidden>{format(shown)}</span>
    </span>
  );
}

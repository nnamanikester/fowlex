// Safe for the browser: data only.
//
// The site's motion rules (Phase 9 remodel, R1; docs/marketing-motion.md). Everything animates toward
// what the page already shows: the markup is the finished state, so with no script, reduced motion or
// Lite mode the visitor sees the end picture, and an animation only plays the way there.

import type { Level } from "./tier";

/** One timing scale for the whole site, in seconds (GSAP's unit). */
export const MOTION = {
  /** An answer to a tap or a hover: a press, a highlight. */
  fast: 0.16,
  /** Something arriving or changing: a card sliding in, a number settling. */
  calm: 0.32,
  /** A short scene played once: a line drawing, a screen filling. */
  scene: 0.9,
  /** Out of the way quickly, settling gently: the curve for nearly everything. */
  ease: "power3.out",
  /** For movements that go and come back (a press). */
  easeInOut: "power2.inOut",
  /** Between items that arrive one after another. */
  stagger: 0.06,
} as const;

/** Whether this visit animates: level 0 (Lite, Data Saver, reduced motion, no WebGL) shows the end picture only. */
export const moves = (level: Level, ready: boolean) => ready && level >= 1;

/** A number on its way from `from` to `to`, `t` of the way (0 to 1), rounded as the screen shows it. */
export function tick(from: number, to: number, t: number, step = 1) {
  const k = Math.min(1, Math.max(0, t));
  return Math.round((from + (to - from) * k) / step) * step;
}

/** How a ticking number is written: whole numbers, naira from kobo, kilograms, or a percentage. */
export type TickFormat = "int" | "naira" | "kg" | "pct";

const INT = new Intl.NumberFormat("en-NG");
const KG = new Intl.NumberFormat("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const PCT = new Intl.NumberFormat("en-NG", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** A number as the vector screens write it: 3,000 · ₦640,000 · 3.35 kg · 4.0%. */
export function formatTick(value: number, format: TickFormat = "int") {
  if (format === "naira") return `₦${INT.format(Math.round(value / 100))}`;
  if (format === "kg") return `${KG.format(value)} kg`;
  if (format === "pct") return `${PCT.format(value)}%`;
  return INT.format(Math.round(value));
}

/** The site's workbenches (the motion kit) exist in development and previews, never in production. */
export function workbenchAllowed(env: Record<string, string | undefined>) {
  return env.VERCEL_ENV !== "production" && !(env.NODE_ENV === "production" && !env.VERCEL_ENV);
}

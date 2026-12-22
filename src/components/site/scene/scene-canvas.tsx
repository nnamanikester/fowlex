"use client";

import * as React from "react";
import { Canvas, type CanvasProps, useThree } from "@react-three/fiber";
import { PerformanceMonitor } from "@react-three/drei";

import { onScrollSpeed } from "./scroll";
import type { Level } from "@/lib/site/tier";

/** How sharp the canvas may draw at each level (device pixels per CSS pixel), from and to. */
export const DPR: Record<2 | 3, [number, number]> = { 2: [0.75, 1.25], 3: [1, 1.75] };

/** Faster than this (CSS px per second), the scene holds its frame; it draws again below half of it. */
export const FAST_SCROLL = 2600;
/** A fast scroll is over once the page has been still this long (a jump sends no "stopped" event). */
export const SETTLE_MS = 180;

/**
 * The site's canvas (only scene modules import it, so three.js loads with them): no antialiasing,
 * resolution that drops when frames slow (drei's PerformanceMonitor) and climbs back when they
 * recover, drawn only while on screen, and held during fast scrolls (Stripe's globe did both).
 */
export function SceneCanvas({
  level,
  children,
  ...props
}: { level: Level; children?: React.ReactNode } & Omit<CanvasProps, "dpr" | "frameloop" | "children">) {
  const range = DPR[level >= 3 ? 3 : 2];
  const [dpr, setDpr] = React.useState(range[1]);
  return (
    <Canvas {...props} dpr={dpr} gl={{ antialias: false, powerPreference: "high-performance", alpha: true }}>
      <PerformanceMonitor
        onDecline={() => setDpr((d) => Math.max(range[0], +(d - 0.25).toFixed(2)))}
        onIncline={() => setDpr((d) => Math.min(range[1], +(d + 0.25).toFixed(2)))}
      />
      <Pausing />
      {children}
    </Canvas>
  );
}

/** Stops the frame loop off screen and during fast scrolls, without re-rendering React. */
export function Pausing() {
  const { gl, setFrameloop } = useThree((s) => ({ gl: s.gl, setFrameloop: s.setFrameloop }));
  React.useEffect(() => {
    let onScreen = true;
    let fast = false;
    const apply = () => setFrameloop(onScreen && !fast ? "always" : "never");
    const watch =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(([e]) => {
            onScreen = e.isIntersecting;
            apply();
          });
    watch?.observe(gl.domElement);
    let settle: ReturnType<typeof setTimeout> | undefined;
    const stop = onScrollSpeed((speed) => {
      clearTimeout(settle);
      const next = fast ? speed > FAST_SCROLL / 2 : speed > FAST_SCROLL;
      if (next !== fast) {
        fast = next;
        apply();
      }
      // A jump (a link, End, Page Down) is one fast sample and then silence: draw again once it's still.
      if (fast)
        settle = setTimeout(() => {
          fast = false;
          apply();
        }, SETTLE_MS);
    });
    return () => {
      clearTimeout(settle);
      watch?.disconnect();
      stop();
    };
  }, [gl, setFrameloop]);
  return null;
}

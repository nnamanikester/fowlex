import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Where a sparkline's points and its fill's floor sit in a 100×32 box. The scale runs from the
 * lowest value (or zero) to the highest (or zero), so losses stay inside the box; the fill rests
 * on the zero line. Flat at the bottom when everything is zero.
 */
export function sparkShape(values: number[]) {
  const min = Math.min(...values, 0);
  const range = Math.max(...values, 0) - min || 1;
  const y = (v: number) => (30 - ((v - min) / range) * 26).toFixed(2);
  const step = 100 / (values.length - 1);
  return {
    points: values.map((v, i) => `${(i * step).toFixed(2)},${y(v)}`),
    floor: min < 0 ? y(0) : "32",
  };
}

/**
 * A small trend line for a metric card: the shape, not the numbers (the card says those), so it
 * is hidden from screen readers.
 */
export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  const id = React.useId();
  if (values.length < 2) return null;
  const { points, floor } = sparkShape(values);
  return (
    <svg
      aria-hidden
      viewBox="0 0 100 32"
      preserveAspectRatio="none"
      className={cn("h-10 w-full overflow-visible text-brand", className)}
    >
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,${floor} ${points.join(" ")} 100,${floor}`} fill={`url(#${id})`} />
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

"use client";

import * as React from "react";
import { Minus, Plus } from "lucide-react";

import { BAG_STEP, bagLevelLabel } from "@/lib/logs/rules";
import { cn } from "@/lib/utils";

const STEP = BAG_STEP;
const fit = (n: number) => Math.min(1, Math.max(0, Math.round(n / STEP) * STEP));

// The sack, drawn in a 100 × 120 box: a tied neck at the top, a body that widens to the base.
const SACK =
  "M38 6 C38 2 62 2 62 6 L60 16 C78 20 90 34 92 58 L94 104 C94 113 87 118 78 118 L22 118 C13 118 6 113 6 104 L8 58 C10 34 22 20 40 16 Z";
// The feed inside can't rise above the neck.
const TOP = 18;
const BOTTOM = 118;

/**
 * How full the open bag is, judged by eye: a sack that fills as it goes up, in sixteenths (each
 * quarter in four, marked on the bag), never in between. Tap or drag on the bag, use the − and +
 * buttons, or the arrow keys. Nothing to type or measure. `value` is 0 to 1. `describe` says a
 * level in words ("⅜ left" by default; "⅜ of a bag used" for part of a bag used).
 */
export function BagLevel({
  id,
  value,
  onChange,
  label,
  invalid,
  describedBy,
  describe = bagLevelLabel,
  unset = "Tap the bag to show how full it is",
}: {
  describe?: (level: number) => string;
  /** Said before a level is chosen. */
  unset?: string;
  id: string;
  value: number | null;
  onChange: (next: number) => void;
  /** What it's asking, read with the slider: "How full is the open bag now?" */
  label: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const level = value ?? 0;
  const set = (n: number) => onChange(fit(n));
  const box = React.useRef<SVGSVGElement>(null);
  const dragging = React.useRef(false);
  const fromPointer = (clientY: number) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect?.height) return;
    // The pointer's height on the bag, from its base (0) to its neck (1).
    const y = ((clientY - rect.top) / rect.height) * 120;
    set((BOTTOM - y) / (BOTTOM - TOP));
  };
  const fill = value === null ? 0 : level * (BOTTOM - TOP);
  const clipId = `${id}-sack`;
  const button =
    "focus-ring grid size-14 shrink-0 touch-manipulation place-items-center rounded-2xl border border-line-strong bg-surface text-fg shadow-button active:scale-95 disabled:opacity-40 [&_svg]:size-6";

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex items-center gap-4">
        <button
          type="button"
          className={button}
          aria-label="Less in the bag"
          disabled={value !== null && level <= 0}
          onClick={() => set(value === null ? 0 : level - STEP)}
        >
          <Minus aria-hidden />
        </button>
        <div
          id={id}
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={1}
          aria-valuenow={value ?? undefined}
          aria-valuetext={value === null ? "Not set" : describe(level)}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onKeyDown={(e) => {
            const step = { ArrowUp: STEP, ArrowRight: STEP, ArrowDown: -STEP, ArrowLeft: -STEP }[e.key];
            if (step !== undefined) set(level + step);
            else if (e.key === "Home") set(0);
            else if (e.key === "End") set(1);
            else return;
            e.preventDefault();
          }}
          onPointerDown={(e) => {
            dragging.current = true;
            e.currentTarget.setPointerCapture?.(e.pointerId);
            fromPointer(e.clientY);
          }}
          onPointerMove={(e) => dragging.current && fromPointer(e.clientY)}
          onPointerUp={() => (dragging.current = false)}
          onPointerCancel={() => (dragging.current = false)}
          className={cn(
            "focus-ring cursor-pointer touch-none select-none rounded-2xl p-1",
            invalid && "ring-2 ring-danger",
          )}
        >
          <svg ref={box} viewBox="0 0 100 120" className="h-40 w-32" aria-hidden>
            <defs>
              <clipPath id={clipId}>
                <path d={SACK} />
              </clipPath>
            </defs>
            <path d={SACK} className="fill-surface-muted" />
            <rect
              x="0"
              y={BOTTOM - fill}
              width="100"
              height={fill}
              clipPath={`url(#${clipId})`}
              className="fill-brand transition-all duration-150"
            />
            {/* A short tick at each side for every sixteenth, and a line across at each quarter. */}
            {Array.from({ length: 15 }, (_, i) => (i + 1) / 16)
              .filter((t) => t % 0.25 !== 0)
              .map((t) => (
                <g key={t} clipPath={`url(#${clipId})`} className="stroke-line-strong" strokeWidth="1">
                  <line x1="0" x2="16" y1={BOTTOM - t * (BOTTOM - TOP)} y2={BOTTOM - t * (BOTTOM - TOP)} />
                  <line x1="84" x2="100" y1={BOTTOM - t * (BOTTOM - TOP)} y2={BOTTOM - t * (BOTTOM - TOP)} />
                </g>
              ))}
            {[0.25, 0.5, 0.75].map((q) => (
              <line
                key={q}
                x1="14"
                x2="86"
                y1={BOTTOM - q * (BOTTOM - TOP)}
                y2={BOTTOM - q * (BOTTOM - TOP)}
                clipPath={`url(#${clipId})`}
                className="stroke-line-strong"
                strokeDasharray="3 4"
                strokeWidth="1"
              />
            ))}
            <path d={SACK} className="fill-none stroke-fg" strokeWidth="2.5" strokeLinejoin="round" />
            <path d="M36 12 L64 12" className="stroke-fg" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
        </div>
        <button
          type="button"
          className={button}
          aria-label="More in the bag"
          disabled={level >= 1}
          onClick={() => set(value === null ? 1 : level + STEP)}
        >
          <Plus aria-hidden />
        </button>
      </div>
      <p className="text-center text-lg font-semibold text-fg" aria-hidden>
        {value === null ? unset : describe(level)}
      </p>
    </div>
  );
}

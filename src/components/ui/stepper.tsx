"use client";

import * as React from "react";
import { Minus, Plus } from "lucide-react";

import { inputClasses } from "./input";
import { cn } from "@/lib/utils";

/** After a press is held this long, the count keeps moving, faster the longer it's held. */
const HOLD_MS = 400;

/**
 * A count with big − and + buttons either side, for thumbs in a poultry house: tap to adjust, hold
 * to keep counting, or type the number. Never below `min` or above `max`. `size="lg"` is the
 * simple log's: bigger buttons and number, for older eyes and hands.
 */
export function Stepper({
  id,
  value,
  onChange,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
  label,
  invalid,
  describedBy,
  size = "md",
}: {
  id: string;
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  label: string;
  invalid?: boolean;
  describedBy?: string;
  size?: "md" | "lg";
}) {
  const safe = Number.isFinite(value) ? value : min;
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  // The latest count and onChange for a held button, which keeps firing after renders.
  const latest = React.useRef({ safe, onChange, clamp });
  React.useEffect(() => {
    latest.current = { safe, onChange, clamp };
  });
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // A held press already counted: the click that ends it mustn't count one more.
  const held = React.useRef(false);
  const stop = React.useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  React.useEffect(() => stop, [stop]);
  const hold = (step: number) => {
    stop();
    held.current = false;
    let delay = HOLD_MS;
    // Its own running count: the screen may not have caught up between quick repeats.
    let now = latest.current.safe;
    const tick = () => {
      held.current = true;
      const { onChange: change, clamp: fit } = latest.current;
      const next = fit(now + step);
      if (next === now) return stop();
      now = next;
      change(next);
      delay = Math.max(60, delay * 0.8);
      timer.current = setTimeout(tick, delay);
    };
    timer.current = setTimeout(tick, HOLD_MS);
  };

  const big = size === "lg";
  const button = cn(
    "focus-ring grid shrink-0 touch-manipulation select-none place-items-center rounded-xl border border-line-strong bg-surface text-fg shadow-button active:scale-95 disabled:opacity-40",
    big ? "size-16 rounded-2xl [&_svg]:size-7" : "size-14 [&_svg]:size-5",
  );
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        className={button}
        aria-label={`One less ${label.toLowerCase()}`}
        disabled={safe <= min}
        onClick={() => {
          if (held.current) held.current = false;
          else onChange(clamp(safe + -1));
        }}
        onPointerDown={() => hold(-1)}
        onPointerUp={() => stop()}
        onPointerLeave={() => stop()}
        onPointerCancel={() => stop()}
        onContextMenu={(e) => e.preventDefault()}
      >
        <Minus aria-hidden />
      </button>
      <input
        id={id}
        inputMode="numeric"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        value={Number.isFinite(value) ? String(value) : ""}
        onChange={(e) => {
          const raw = e.target.value.replace(/\D/g, "");
          onChange(raw === "" ? Number.NaN : Math.min(max, Number(raw)));
        }}
        onFocus={(e) => e.target.select()}
        className={cn(
          inputClasses,
          "num text-center font-semibold",
          big ? "h-16 text-4xl sm:text-4xl" : "h-14 text-2xl sm:text-2xl",
        )}
      />
      <button
        type="button"
        className={button}
        aria-label={`One more ${label.toLowerCase()}`}
        disabled={safe >= max}
        onClick={() => {
          if (held.current) held.current = false;
          else onChange(clamp(safe + 1));
        }}
        onPointerDown={() => hold(1)}
        onPointerUp={() => stop()}
        onPointerLeave={() => stop()}
        onPointerCancel={() => stop()}
        onContextMenu={(e) => e.preventDefault()}
      >
        <Plus aria-hidden />
      </button>
    </div>
  );
}

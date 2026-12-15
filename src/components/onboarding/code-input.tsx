"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Six digits from an email or a text: one real input (so pasting, and the phone offering the code,
 * fill all of it at once) drawn as six boxes. It sends itself when the sixth digit is in.
 */
export const CodeInput = React.forwardRef<
  HTMLInputElement,
  {
    id: string;
    value: string;
    onChange: (value: string) => void;
    onComplete?: (value: string) => void;
    invalid?: boolean;
    describedBy?: string;
    disabled?: boolean;
    label?: string;
    length?: number;
    /** Shown as dots, for a PIN. */
    secret?: boolean;
    /** It was right: the boxes turn green and breathe out once. */
    success?: boolean;
  }
>(function CodeInput(
  {
    id,
    value,
    onChange,
    onComplete,
    invalid,
    describedBy,
    disabled,
    label = "The 6-digit code",
    length = 6,
    secret,
    success = false,
  },
  ref,
) {
  const [focused, setFocused] = React.useState(false);
  // Digits that arrived together (a paste, the phone filling the code) land one after another.
  const [burst, setBurst] = React.useState({ value, from: value.length });
  if (burst.value !== value)
    setBurst({ value, from: value.length - burst.value.length > 1 ? burst.value.length : value.length });
  const digits = value.split("");
  return (
    <div className="relative">
      <input
        ref={ref}
        id={id}
        value={value}
        onChange={(e) => {
          const next = e.target.value.replace(/\D/g, "").slice(0, length);
          onChange(next);
          if (next.length === length && next !== value) onComplete?.(next);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        inputMode="numeric"
        autoComplete={secret ? "off" : "one-time-code"}
        pattern={`\\d{${length}}`}
        maxLength={length}
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        disabled={disabled}
        spellCheck={false}
        className="absolute inset-0 z-10 h-full w-full cursor-text bg-transparent text-transparent caret-transparent opacity-[0.01] outline-none"
      />
      <div aria-hidden className="grid gap-2" style={{ gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` }}>
        {Array.from({ length }, (_, i) => {
          const active = focused && (i === digits.length || (i === length - 1 && digits.length === length));
          return (
            <span
              key={i}
              className={cn(
                "num grid h-16 place-items-center rounded-xl border-2 bg-surface font-mono text-[28px] font-semibold text-fg-heading transition-colors",
                success
                  ? "ob-glow ob-glow-now border-success text-success-fg"
                  : invalid
                    ? "border-danger"
                    : active
                      ? "border-brand ring-4 ring-brand/15"
                      : "border-line-strong",
                disabled && "bg-surface-subtle text-fg-muted",
              )}
            >
              {digits[i] ? (
                // Each digit lands in its box as it's typed (or one after another when pasted).
                <span
                  key={`${i}-${digits[i]}`}
                  className="ob-pop"
                  style={i >= burst.from ? { animationDelay: `${(i - burst.from) * 45}ms` } : undefined}
                >
                  {secret ? "•" : digits[i]}
                </span>
              ) : active ? (
                <span className="h-7 w-0.5 animate-pulse bg-brand" />
              ) : (
                ""
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
});

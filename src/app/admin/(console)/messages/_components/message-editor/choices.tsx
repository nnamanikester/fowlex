"use client";

import { cn } from "@/lib/utils";

/** The plans and states a message can be for. */
export type Choices = { plans: { key: string; name: string }[]; states: string[] };

/** Ticks among a few: plans, states. */
export function Choices({
  label,
  options,
  chosen,
  onChange,
  error,
}: {
  label: string;
  options: { value: string; label: string }[];
  chosen: string[];
  onChange: (v: string[]) => void;
  error: string | null;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-fg">{label}</legend>
      {options.length ? (
        <div className="flex flex-wrap gap-2">
          {options.map((o) => {
            const on = chosen.includes(o.value);
            return (
              <button
                key={o.value}
                type="button"
                aria-pressed={on}
                onClick={() => onChange(on ? chosen.filter((x) => x !== o.value) : [...chosen, o.value])}
                className={cn(
                  "focus-ring rounded-full border px-3 py-1 text-sm",
                  on
                    ? "border-brand-line bg-brand-subtle font-semibold text-brand-fg"
                    : "border-line bg-surface text-fg-muted hover:text-fg",
                )}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-fg-muted">None to choose from yet.</p>
      )}
      {error && <p className="text-sm text-danger-fg">{error}</p>}
    </fieldset>
  );
}

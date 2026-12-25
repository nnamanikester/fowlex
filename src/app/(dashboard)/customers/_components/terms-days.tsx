"use client";

import { Input } from "@/components/ui/input";

/** Common payment terms, one tap each; any other number can be typed. */
const TERMS = [0, 7, 14, 30];

/** The days a customer has to pay an invoice: on delivery, 7, 14 or 30 days a tap, or typed. */
export function TermsDays({
  id,
  label,
  value,
  onChange,
  error,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (days: number) => void;
  error?: string;
}) {
  return (
    <div>
      <p id={`${id}-label`} className="mb-1.5 text-sm font-semibold text-fg">
        {label}
      </p>
      <div role="group" aria-labelledby={`${id}-label`} className="flex flex-wrap items-center gap-2">
        {TERMS.map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={value === d}
            onClick={() => onChange(d)}
            className="focus-ring min-h-11 rounded-lg border border-line px-3 text-sm font-semibold text-fg aria-pressed:border-brand aria-pressed:bg-brand-subtle"
          >
            {d === 0 ? "On delivery" : `${d} days`}
          </button>
        ))}
        <Input
          id={id}
          aria-label="Days to pay"
          aria-invalid={error ? true : undefined}
          inputMode="numeric"
          className="num w-24"
          value={String(value)}
          onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, "").slice(0, 3) || 0))}
        />
      </div>
      {error && <p className="mt-1 text-[13px] font-medium text-danger-fg">{error}</p>}
    </div>
  );
}

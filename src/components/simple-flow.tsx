"use client";

import * as React from "react";

import { Field } from "@/components/auth";
import { Stepper } from "@/components/ui/stepper";
import { cn } from "@/lib/utils";

/*
 * The pieces of the simple screens (the daily log for farm hands, the store count): one question
 * a screen in big words, big answers to tap, and big counters. Nothing to type or measure.
 */

/** One question a screen: big words, then the answers. */
export function Question({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-5">
      <div className="space-y-1">
        <h2 className="font-display text-2xl font-bold text-fg-heading">{title}</h2>
        {hint && <p className="text-base text-fg-muted">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/** A big answer to tap. Disabled with a reason, it says why under the title. */
export function Choice({
  selected,
  onSelect,
  title,
  detail,
  icon,
  tone = "brand",
  disabledReason,
  label,
}: {
  /** Its name when the title alone isn't enough ("Yes" for which vaccine?). */
  label?: string;
  selected: boolean;
  onSelect: () => void;
  title: string;
  detail?: string;
  icon?: React.ReactNode;
  tone?: "brand" | "success" | "warning";
  disabledReason?: string;
}) {
  const off = !!disabledReason;
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-disabled={off || undefined}
      aria-label={label}
      onClick={() => !off && onSelect()}
      className={cn(
        "focus-ring flex min-h-20 w-full items-center gap-4 rounded-2xl border-2 px-5 py-4 text-left transition-colors [&_svg]:size-7 [&_svg]:shrink-0",
        off
          ? "cursor-not-allowed border-line bg-surface-muted text-fg-subtle"
          : selected
            ? "border-brand bg-brand-subtle"
            : "border-line bg-surface hover:border-line-strong",
        !off && tone === "success" && "[&_svg]:text-success-fg",
        !off && tone === "warning" && "[&_svg]:text-warning-fg",
      )}
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block text-xl font-bold">{title}</span>
        {detail && <span className="block text-base text-fg-muted">{detail}</span>}
        {disabledReason && <span className="block text-base font-medium">{disabledReason}</span>}
      </span>
    </button>
  );
}

export function Count({
  id,
  label,
  unit,
  value,
  onChange,
  max,
  invalid,
  hint,
}: {
  hint?: string;
  id: string;
  label: string;
  unit: string;
  value: number;
  onChange: (n: number) => void;
  max?: number;
  /** Marks it: the words are said once, above the Next button. */
  invalid?: boolean;
}) {
  return (
    <Field id={id} label={label} hint={hint}>
      {(a11y) => (
        <Stepper
          id={a11y.id}
          label={unit}
          value={value}
          onChange={(v) => onChange(Number.isFinite(v) ? v : 0)}
          max={max}
          size="lg"
          invalid={invalid}
          describedBy={a11y["aria-describedby"]}
        />
      )}
    </Field>
  );
}

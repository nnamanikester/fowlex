"use client";

import * as React from "react";
import { DrawnTick } from "@/components/onboarding/motion";

import { Field } from "@/components/auth";
import { Stepper } from "@/components/ui/stepper";
import { cn } from "@/lib/utils";

/*
 * The pieces of the simple screens (the daily log for farm hands, the store count): one question
 * a screen in big words, big answers to tap, and big counters. Nothing to type or measure.
 */

/**
 * One question a screen: big words, then the answers. A screen of its own (sign-up, setup) makes
 * it the page's heading (`as="h1"`, focused when the screen arrives through `headingRef`), with
 * its section's icon above it.
 */
export function Question({
  title,
  hint,
  children,
  as: Heading = "h2",
  headingRef,
  icon,
  staggered = false,
}: {
  title: string;
  hint?: React.ReactNode;
  children?: React.ReactNode;
  as?: "h1" | "h2";
  headingRef?: React.Ref<HTMLHeadingElement>;
  icon?: React.ReactNode;
  /** Its parts arrive one after another: the icon, the question, the hint, then the answers (sign-up and setup). */
  staggered?: boolean;
}) {
  const own = Heading === "h1";
  const turn = (i: number) =>
    staggered ? { className: "ob-item", style: { "--ob-i": i } as React.CSSProperties } : {};
  return (
    <section className={own ? "space-y-7" : "space-y-5"}>
      <div className={own ? "space-y-2.5" : "space-y-1"}>
        {icon && <div {...turn(0)}>{icon}</div>}
        <Heading
          ref={headingRef}
          tabIndex={headingRef ? -1 : undefined}
          style={turn(1).style}
          className={cn(
            "font-display font-bold text-fg-heading outline-none",
            own ? "text-balance text-[1.75rem] leading-tight tracking-tight sm:text-3xl" : "text-2xl",
            turn(1).className,
          )}
        >
          {title}
        </Heading>
        {hint && (
          <p
            style={turn(2).style}
            className={cn("text-fg-muted", own ? "text-[17px] leading-7" : "text-base", turn(2).className)}
          >
            {hint}
          </p>
        )}
      </div>
      {staggered ? <div {...turn(3)}>{children}</div> : children}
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
  mark,
}: {
  /** Its name when the title alone isn't enough ("Yes" for which vaccine?). */
  label?: string;
  /** A tick box (choose any) or a round mark (choose one) at its end, so the kind of choice is plain. */
  mark?: "check" | "radio";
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
        "focus-ring flex min-h-20 w-full items-center gap-4 rounded-2xl border-2 px-5 py-4 text-left transition-[transform,background-color,border-color] duration-150 ease-out active:scale-[0.98] motion-reduce:active:scale-100 [&_svg]:size-7 [&_svg]:shrink-0",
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
      {mark && !off && (
        <span
          aria-hidden
          className={cn(
            "grid size-6 shrink-0 place-items-center border-2 transition-colors [&_svg]:!size-4",
            mark === "check" ? "rounded-md" : "rounded-full",
            selected ? "border-brand bg-brand text-white dark:text-charcoal" : "border-line-strong bg-surface",
          )}
        >
          {selected && (mark === "check" ? <DrawnTick /> : <span className="ob-pop size-2 rounded-full bg-current" />)}
        </span>
      )}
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
  min,
  invalid,
  hint,
}: {
  hint?: string;
  min?: number;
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
          min={min}
          size="lg"
          invalid={invalid}
          describedBy={a11y["aria-describedby"]}
        />
      )}
    </Field>
  );
}

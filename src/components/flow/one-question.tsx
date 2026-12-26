"use client";

import * as React from "react";
import { ChevronRight } from "lucide-react";

import { FlowBar, type FlowAction, FlowSheet } from "./flow";
import { Question } from "@/components/simple-flow";
import { READ_ONLY_HINT, useCanChange } from "@/lib/read-only";
import { cn } from "@/lib/utils";

/*
 * One-question cards (docs/flows.md, "Settings and account"): what's set once and changed rarely (a
 * farm's name, the invoice numbers, your phone) reads as a list of answers, and a tap on one asks
 * just that question again, in a sheet with Save. Nothing is a long form to scroll and save at once.
 */

/** A list of answers under a heading: each row is one setting, a tap to change it. */
export function Answers({
  title,
  description,
  children,
  className,
}: {
  title?: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const id = React.useId();
  return (
    <section aria-labelledby={title ? id : undefined} className={cn("space-y-2", className)}>
      {title && (
        <div className="px-1">
          <h2 id={id} className="text-base font-bold text-fg-heading">
            {title}
          </h2>
          {description && <p className="text-sm text-fg-muted">{description}</p>}
        </div>
      )}
      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        {children}
      </ul>
    </section>
  );
}

/**
 * One setting and its answer ("Days to pay · 14 days"); a tap opens its question. Changing is
 * views-only while the business can't change things: it says so and shows the plans, like the kit's
 * buttons. `onChange` absent: it only shows the answer.
 */
export function AnswerRow({
  label,
  value,
  hint,
  onChange,
  empty = "Not set",
}: {
  label: string;
  value: React.ReactNode;
  /** A short line under the answer: what it's used for. */
  hint?: React.ReactNode;
  onChange?: () => void;
  /** Said when there's no answer yet. */
  empty?: string;
}) {
  const readOnly = useCanChange();
  const unset = value === null || value === undefined || value === "";
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-fg-muted">{label}</span>
        <span className={cn("block break-words text-base font-semibold", unset ? "text-fg-subtle" : "text-fg")}>
          {unset ? empty : value}
        </span>
        {hint && <span className="mt-0.5 block text-sm text-fg-muted">{hint}</span>}
      </span>
      {onChange && <ChevronRight className="size-5 shrink-0 text-fg-subtle" aria-hidden />}
    </>
  );
  if (!onChange) return <li className="flex min-h-16 items-center gap-3 px-4 py-3">{body}</li>;
  return (
    <li>
      <button
        type="button"
        aria-disabled={readOnly.canChange ? undefined : true}
        title={readOnly.canChange ? undefined : READ_ONLY_HINT}
        onClick={() => (readOnly.canChange ? onChange() : readOnly.blocked())}
        className="focus-ring flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-subtle active:bg-surface-subtle"
      >
        {body}
      </button>
    </li>
  );
}

/**
 * One question in a sheet, then Save: a setting changed on its own. The sheet's title names the
 * action ("Change the farm's name"); Back (when given) returns to where it was opened from.
 */
export function QuestionSheet({
  title,
  question,
  hint,
  onClose,
  onBack = null,
  save,
  problem,
  busy = false,
  help,
  children,
}: {
  title: string;
  question: string;
  hint?: React.ReactNode;
  onClose: () => void;
  onBack?: (() => void) | null;
  /** The one main button: Save, or what it does ("Send a code"). */
  save: FlowAction | null;
  problem?: React.ReactNode;
  busy?: boolean;
  help?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <FlowSheet
      title={title}
      help={help}
      onClose={() => !busy && onClose()}
      step="question"
      order={["question"]}
      bar={<FlowBar onBack={onBack} busy={busy} problem={problem} primary={save} />}
    >
      <Question title={question} hint={hint}>
        {children}
      </Question>
    </FlowSheet>
  );
}

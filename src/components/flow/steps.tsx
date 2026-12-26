"use client";

import * as React from "react";
import { CalendarDays, Plus, Search } from "lucide-react";

import { Stagger } from "@/components/onboarding/motion";
import { Choice, Count } from "@/components/simple-flow";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { addDays, formatRange } from "@/lib/dates";
import { naira } from "@/lib/flows/words";
import { cn } from "@/lib/utils";

import { type AddKind, type AddRecords, FlowFrameContext, type Prefill, useFlowHost } from "./frame";

export { Choice, Count, Question } from "@/components/simple-flow";
export { BagLevel } from "@/components/ui/bag-level";

/** "Usually Feed mill": what Fowlex chose for them from last time, quiet, beside the answer. */
export function Usually({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-full bg-brand-subtle px-2.5 py-0.5 text-sm font-semibold text-brand-fg">
      Usually {children}
    </span>
  );
}

export type Option<V extends string> = {
  value: V;
  title: string;
  detail?: string;
  icon?: React.ReactNode;
  disabledReason?: string;
};

/**
 * One decision: big answers, one tap. The usual answer is marked "Usually", and a step that goes
 * on by itself (`onChoose` moving the flow) needs no Next.
 */
export function ChoiceStep<V extends string>({
  options,
  value,
  onChoose,
  usual,
}: {
  options: Option<V>[];
  value: V | null;
  onChoose: (value: V) => void;
  /** The answer Fowlex expects from last time. */
  usual?: V | null;
}) {
  return (
    <Stagger className="grid gap-3" from={1}>
      {options.map((o) => (
        <Choice
          key={o.value}
          selected={value === o.value}
          onSelect={() => onChoose(o.value)}
          title={o.title}
          detail={o.value === usual ? [o.detail, "Usually this"].filter(Boolean).join(" · ") : o.detail}
          icon={o.icon}
          disabledReason={o.disabledReason}
        />
      ))}
    </Stagger>
  );
}

/** Yes or No, big. */
export function YesNo({
  value,
  onAnswer,
  yes = "Yes",
  no = "No",
  yesDetail,
  noDetail,
}: {
  value: boolean | null;
  onAnswer: (yes: boolean) => void;
  yes?: string;
  no?: string;
  yesDetail?: string;
  noDetail?: string;
}) {
  return (
    <Stagger className="grid gap-3" from={1}>
      <Choice selected={value === true} onSelect={() => onAnswer(true)} title={yes} detail={yesDetail} />
      <Choice selected={value === false} onSelect={() => onAnswer(false)} title={no} detail={noDetail} />
    </Stagger>
  );
}

/** How many, with big − and + (a number pad when typed), and the usual counts a tap each (`quick`). */
export function CountStep({
  quick = [],
  ...props
}: React.ComponentProps<typeof Count> & {
  /** Counts a tap away ("1, 2, 5, 10, 20"), those over `max` left off. */
  quick?: number[];
}) {
  const shown = quick.filter((q) => props.max === undefined || q <= props.max);
  return (
    <div className="space-y-4">
      <Count {...props} />
      {shown.length > 0 && (
        <div role="group" aria-label="Quick counts" className="flex flex-wrap gap-2">
          {shown.map((q) => (
            <button
              key={q}
              type="button"
              aria-pressed={props.value === q}
              onClick={() => props.onChange(q)}
              className={cn(
                "focus-ring num min-h-12 min-w-14 rounded-xl border px-4 text-lg font-semibold transition-colors",
                props.value === q
                  ? "border-brand bg-brand-subtle text-brand-fg"
                  : "border-line-strong bg-surface text-fg hover:border-fg-subtle",
              )}
            >
              {q.toLocaleString("en-NG")}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Naira, on the number pad, big; the usual amount one tap away. */
export function AmountStep({
  id,
  label,
  value,
  onChange,
  usualKobo,
  invalid,
}: {
  id: string;
  label: string;
  value: number | null;
  onChange: (kobo: number | null) => void;
  usualKobo?: number | null;
  invalid?: boolean;
}) {
  return (
    <div className="space-y-3">
      <label htmlFor={id} className="block text-lg font-semibold text-fg">
        {label}
      </label>
      <MoneyInput
        id={id}
        group
        value={value}
        onChange={onChange}
        aria-invalid={invalid || undefined}
        placeholder="0"
        className="h-16 text-3xl font-semibold sm:text-3xl"
      />
      {usualKobo ? (
        <button
          type="button"
          onClick={() => onChange(usualKobo)}
          className="focus-ring rounded-full"
          aria-label={`Use the usual ${naira(usualKobo)}`}
        >
          <Usually>{naira(usualKobo)}</Usually>
        </button>
      ) : null}
    </div>
  );
}

export type PickOption = {
  id: string;
  title: string;
  detail?: string;
  /** Words it's found by besides its title and detail. */
  words?: string;
};

/** "Add" as the last answer of a pick: the kind it adds, and what to do with the new record. */
export type PickAdd<K extends AddKind = AddKind> = {
  kind: K;
  /** What the add flow starts with besides the name typed ("supplies: chicks"). */
  prefill?: Prefill;
  /** The new record, saved: choose it and go on. */
  onAdded: (record: AddRecords[K]) => void;
};

/**
 * One from a list (a person, an item, an expense), searchable when the list is long. With `add`,
 * the last answer adds a new one ("Add “Mama Ngozi” as a new customer"): the kind's add flow runs
 * inside this flow's frame, the name typed to start with, and the new record comes back to `onAdded`.
 * It's offered unless what's typed is already on the list, and only where the dashboard's flow host
 * offers that kind (a role that can't save one doesn't see it).
 */
export function PickStep<K extends AddKind = AddKind>({
  options,
  value,
  onPick,
  label,
  usual,
  searchFrom = 6,
  empty,
  add,
}: {
  options: PickOption[];
  value: string | null;
  onPick: (id: string) => void;
  /** What the search box says it searches ("Search expenses"). */
  label: string;
  usual?: string | null;
  /** Shows the search box from this many options. */
  searchFrom?: number;
  /** Said when nothing is there to pick. */
  empty?: React.ReactNode;
  /** A new one can be added from here (`{ kind: "customer", onAdded }`). */
  add?: PickAdd<K>;
}) {
  const [query, setQuery] = React.useState("");
  const host = useFlowHost();
  const frame = React.useContext(FlowFrameContext);
  const adds = add && frame ? host?.flows[add.kind] : undefined;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = options.filter((o) =>
    words.every((w) => `${o.title} ${o.detail ?? ""} ${o.words ?? ""}`.toLowerCase().includes(w)),
  );
  const typed = query.trim().replace(/\s+/g, " ");
  const onList = !!typed && options.some((o) => o.title.toLowerCase() === typed.toLowerCase());
  return (
    <div className="space-y-3">
      {options.length >= searchFrom && (
        <label className="relative block">
          <span className="sr-only">{label}</span>
          <Search
            className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-fg-subtle"
            aria-hidden
          />
          <Input
            type="search"
            value={query}
            placeholder={label}
            onChange={(e) => setQuery(e.target.value)}
            className="h-14 pl-12 text-lg sm:text-lg"
          />
        </label>
      )}
      {!options.length && empty}
      {options.length > 0 && !shown.length && (
        <p className="px-1 text-base text-fg-muted">Nothing matches “{query}”.</p>
      )}
      <div className="grid gap-3">
        {shown.map((o) => (
          <Choice
            key={o.id}
            selected={value === o.id}
            onSelect={() => onPick(o.id)}
            title={o.title}
            detail={o.id === usual ? [o.detail, "Usually this"].filter(Boolean).join(" · ") : o.detail}
          />
        ))}
        {add && adds && !onList && (
          <Choice
            selected={false}
            onSelect={() =>
              frame!.nest({
                kind: add.kind,
                prefill: { ...add.prefill, ...(typed && { name: typed }) },
                onDone: (record) => add.onAdded(record as AddRecords[K]),
              })
            }
            title={typed ? `Add “${typed}” as a new ${adds.noun}` : `Add a new ${adds.noun}`}
            detail={options.length ? undefined : `No ${adds.noun}s saved yet`}
            icon={<Plus aria-hidden />}
          />
        )}
      </div>
    </div>
  );
}

/**
 * Which day: Today and Yesterday a tap each, any day that matters to this flow (`also`, "The day it
 * ran short"), or Other with a date to choose. Never a day after today, unless the flow looks
 * `ahead` (the day an order goes): then Today and Tomorrow, and never a day before today.
 */
export function DayStep({
  value,
  onChange,
  today,
  also,
  min,
  ahead = false,
}: {
  value: string;
  onChange: (day: string) => void;
  today: string;
  also?: { label: string; day: string } | null;
  min?: string;
  ahead?: boolean;
}) {
  const yesterday = addDays(today, -1);
  const tomorrow = addDays(today, 1);
  const fixed = [
    { label: "Today", day: today },
    ahead ? { label: "Tomorrow", day: tomorrow } : { label: "Yesterday", day: yesterday },
    ...(also && also.day !== today && also.day !== (ahead ? tomorrow : yesterday) ? [also] : []),
  ];
  const [other, setOther] = React.useState(() => !fixed.some((f) => f.day === value));
  return (
    <div className="space-y-3">
      <Stagger className="grid gap-3" from={1}>
        {fixed.map((f) => (
          <Choice
            key={f.label}
            selected={!other && value === f.day}
            onSelect={() => {
              setOther(false);
              onChange(f.day);
            }}
            title={f.label}
            detail={formatRange({ from: f.day, to: f.day })}
          />
        ))}
        <Choice
          selected={other}
          onSelect={() => setOther(true)}
          title="Another day"
          icon={<CalendarDays aria-hidden />}
        />
      </Stagger>
      {other && (
        <label className={cn("block space-y-2")}>
          <span className="block text-base font-semibold text-fg">Which day?</span>
          <Input
            type="date"
            value={value}
            max={ahead ? undefined : today}
            min={ahead ? today : min}
            onChange={(e) => e.target.value && onChange(e.target.value)}
            className="h-14 text-lg sm:text-lg"
          />
        </label>
      )}
    </div>
  );
}

/** Words typed in, big (a name, a phone number): the one thing a step asks, with its label as the question. */
export function TextStep({
  id,
  label,
  value,
  onChange,
  onDone,
  invalid,
  hint,
  ...input
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Enter on the keyboard: on to the next step. */
  onDone?: () => void;
  invalid?: boolean;
  hint?: string;
} & Pick<React.ComponentProps<"input">, "placeholder" | "maxLength" | "type" | "inputMode" | "autoComplete">) {
  return (
    <div className="space-y-3">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Input
        {...input}
        id={id}
        value={value}
        autoFocus
        aria-invalid={invalid || undefined}
        aria-describedby={hint ? `${id}-hint` : undefined}
        enterKeyHint={onDone ? "next" : undefined}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && onDone) {
            e.preventDefault();
            onDone();
          }
        }}
        className="h-16 text-2xl font-semibold sm:text-2xl"
      />
      {hint && (
        <p id={`${id}-hint`} className="text-base text-fg-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

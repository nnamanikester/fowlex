import * as React from "react";

import { cn } from "@/lib/utils";

export type TimelineTone = "neutral" | "brand" | "success" | "warning" | "danger" | "info";

export type TimelineEvent = {
  id: string;
  /** When it happened (ISO). */
  at: string;
  /** What happened, as a sentence: "Plan changed to Growth". */
  title: React.ReactNode;
  /** The detail under it: the reason given, the amount, the reference. */
  detail?: React.ReactNode;
  /** Who did it: "Ada Obi (Fowlex)", "Paystack", "The daily job". */
  actor?: string;
  icon?: React.ReactNode;
  tone?: TimelineTone;
};

const DOT: Record<TimelineTone, string> = {
  neutral: "bg-surface-muted text-fg-muted",
  brand: "bg-brand-subtle text-brand-fg",
  success: "bg-success-subtle text-success-fg",
  warning: "bg-warning-subtle text-warning-fg",
  danger: "bg-danger-subtle text-danger-fg",
  info: "bg-info-subtle text-info-fg",
};

const TZ = "Africa/Lagos";
const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });

/** "Today", "Yesterday" or "Mon 14 Dec 2026", by Lagos days, as of `now`. */
export function dayLabel(at: string, now: Date = new Date()) {
  const d = new Date(at);
  const key = dayKey(d);
  if (key === dayKey(now)) return "Today";
  if (key === dayKey(new Date(now.getTime() - 86_400_000))) return "Yesterday";
  return d.toLocaleDateString("en-GB", {
    timeZone: TZ,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Events grouped by Lagos day, newest first, each group in the order given (newest first). */
export function groupByDay(events: TimelineEvent[], now: Date = new Date()) {
  const sorted = [...events].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const groups: { label: string; events: TimelineEvent[] }[] = [];
  for (const e of sorted) {
    const label = dayLabel(e.at, now);
    const last = groups.at(-1);
    if (last?.label === label) last.events.push(e);
    else groups.push({ label, events: [e] });
  }
  return groups;
}

/**
 * Everything that happened to one record, newest first, in days (Today, Yesterday, then dates):
 * what happened, who did it, the time (the exact moment on hover), and its detail (the reason).
 * Colour only backs up the words.
 */
export function Timeline({
  events,
  empty = "Nothing has happened here yet.",
  now,
  className,
}: {
  events: TimelineEvent[];
  empty?: React.ReactNode;
  /** Today, for the day headings (defaults to the clock). */
  now?: Date;
  className?: string;
}) {
  if (!events.length) return <p className={cn("py-6 text-center text-sm text-fg-muted", className)}>{empty}</p>;
  return (
    <div className={cn("space-y-5", className)}>
      {groupByDay(events, now).map((group) => (
        <section key={group.label} aria-label={group.label}>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-fg-subtle">{group.label}</h3>
          <ol className="relative space-y-0">
            {group.events.map((e, i) => {
              const at = new Date(e.at);
              const last = i === group.events.length - 1;
              return (
                <li key={e.id} className="relative flex gap-3 pb-4 last:pb-0">
                  {!last && <span aria-hidden className="absolute left-[0.9375rem] top-8 bottom-0 w-px bg-line" />}
                  <span
                    aria-hidden
                    className={cn(
                      "relative grid size-8 shrink-0 place-items-center rounded-full ring-4 ring-surface [&_svg]:size-3.5",
                      DOT[e.tone ?? "neutral"],
                    )}
                  >
                    {e.icon ?? <span className="size-1.5 rounded-full bg-current" />}
                  </span>
                  <div className="min-w-0 flex-1 pt-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <p className="min-w-0 text-sm font-semibold text-fg">{e.title}</p>
                      <time
                        dateTime={e.at}
                        title={at.toLocaleString("en-GB", { timeZone: TZ, dateStyle: "full", timeStyle: "long" })}
                        className="num shrink-0 text-xs text-fg-subtle"
                      >
                        {at.toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })}
                      </time>
                    </div>
                    {e.actor && <p className="text-xs text-fg-subtle">{e.actor}</p>}
                    {e.detail && <div className="mt-1 text-sm leading-6 text-fg-muted">{e.detail}</div>}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}

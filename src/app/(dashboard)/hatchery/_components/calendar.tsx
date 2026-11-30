"use client";

import * as React from "react";
import { CalendarDays } from "lucide-react";

import { EmptyState, Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { addDays } from "@/lib/dates";
import { type HatcheryEvent, HATCHERY_TASKS, type HatcheryTask, TASK_LABELS } from "@/lib/hatchery/rules";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const TONE: Record<HatcheryTask, "info" | "warning" | "success"> = {
  candle: "info",
  transfer: "warning",
  hatch: "success",
};
const DOT: Record<HatcheryTask, string> = {
  candle: "bg-info",
  transfer: "bg-warning",
  hatch: "bg-success",
};
const monthName = (month: string) =>
  new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}-01T00:00:00Z`),
  );
const dayName = (d: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${d}T00:00:00Z`),
  );
const nextMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};

/** The days of a month laid out Monday to Sunday, with blanks before the 1st. */
function grid(month: string) {
  const first = `${month}-01`;
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const days: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = first; d.startsWith(month); d = addDays(d, 1)) days.push(d);
  return days;
}

/**
 * When the work in the hatchery falls: candling, the move to the hatcher and hatch days, this
 * month and next, so houses and hands are ready. A list of what's coming sits beside it.
 */
export function HatcheryCalendar({ events, today }: { events: HatcheryEvent[]; today: string }) {
  const months = [today.slice(0, 7), nextMonth(today.slice(0, 7))];
  const byDay = new Map<string, HatcheryEvent[]>();
  for (const e of events) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);

  return (
    <Panel title="Hatchery calendar" description="Candling, the move to the hatcher, and hatch days.">
      {events.length === 0 ? (
        <EmptyState
          icon={<CalendarDays />}
          title="Nothing coming up"
          description="Set eggs, and their candling, move and hatch days show here."
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            {months.map((month) => (
              <figure key={month} className="space-y-2">
                <figcaption className="text-sm font-semibold text-fg">{monthName(month)}</figcaption>
                <div
                  role="grid"
                  aria-label={monthName(month)}
                  className="grid grid-cols-[repeat(7,minmax(0,1fr))] gap-1 text-center text-xs"
                >
                  {WEEKDAYS.map((w) => (
                    <span key={w} role="columnheader" className="py-1 font-medium text-fg-subtle">
                      {w.slice(0, 1)}
                      <span className="sr-only">{w.slice(1)}</span>
                    </span>
                  ))}
                  {grid(month).map((d, i) => {
                    const due = d ? (byDay.get(d) ?? []) : [];
                    return d ? (
                      <span
                        key={d}
                        role="gridcell"
                        aria-label={
                          due.length
                            ? `${dayName(d)}: ${due.map((e) => `${TASK_LABELS[e.task]} ${e.number}`).join(", ")}`
                            : undefined
                        }
                        className={cn(
                          "num flex aspect-square min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg",
                          d === today && "ring-1 ring-fg-heading",
                          due.some((e) => e.task === "hatch")
                            ? "bg-success-subtle font-semibold text-fg"
                            : "text-fg-muted",
                        )}
                      >
                        {Number(d.slice(8))}
                        {due.length > 0 && (
                          // One dot for each kind of work that day, however many settings share it.
                          <span className="flex gap-0.5" aria-hidden>
                            {HATCHERY_TASKS.filter((t) => due.some((e) => e.task === t)).map((t) => (
                              <span key={t} className={cn("size-1.5 rounded-full", DOT[t])} />
                            ))}
                          </span>
                        )}
                      </span>
                    ) : (
                      <span key={`blank${i}`} role="gridcell" />
                    );
                  })}
                </div>
              </figure>
            ))}
          </div>
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-fg">Coming up</h3>
            <ul className="divide-y divide-line">
              {events.slice(0, 8).map((e) => (
                <li key={`${e.settingId}${e.task}`} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="block font-medium text-fg">{dayName(e.date)}</span>
                    <span className="block truncate text-xs text-fg-muted">
                      {e.number}: {e.eggs.toLocaleString("en-NG")} eggs in {e.incubatorName}
                    </span>
                  </span>
                  <Badge tone={TONE[e.task]}>{TASK_LABELS[e.task]}</Badge>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Panel>
  );
}

"use client";

import { CircleCheck, LoaderCircle } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { addDays } from "@/lib/dates";
import { SPAN_LABELS, SPANS, spanDays, spanLabel } from "@/lib/logs/rules";
import { cn } from "@/lib/utils";

import { day } from "./helpers";
import { type LogFormModel } from "./log-form-actions";

/** How long the log covers and which day, week or month: with what's logged there already. */
export function WhenLogged({ m }: { m: LogFormModel }) {
  const {
    today,
    batchId,
    date,
    setDate,
    span,
    setSpan,
    endDate,
    setEndDate,
    batch,
    known,
    existing,
    covering,
    choices,
    pickSpan,
    setDayAttempt,
    dayState,
    show,
  } = m;
  return (
    <>
      <div className="space-y-2">
        <span className="text-sm font-semibold text-fg">How long is this log for?</span>
        <Segmented
          label="How long it covers"
          value={span}
          onChange={pickSpan}
          options={SPANS.map((v) => ({ value: v, label: SPAN_LABELS[v] }))}
        />
        {span === "day" ? null : (
          <p className="text-sm text-fg-muted">
            For a {span}&apos;s numbers counted together. Enter the totals for the whole {span}.
          </p>
        )}
      </div>

      {span !== "day" ? (
        <div className="space-y-2">
          <span id="span-label" className="text-sm font-semibold text-fg">
            Which {span}?
          </span>
          {!choices.length && (
            <p className="text-sm text-fg-muted">
              {batch?.code} has no finished {span} yet. Log it day by day until the {span} is over.
            </p>
          )}
          <div role="radiogroup" aria-labelledby="span-label" className="grid gap-2 sm:grid-cols-2">
            {choices.map((c) => {
              const on = c.from === date && c.to === endDate;
              return (
                <button
                  key={c.from}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    setDate(c.from);
                    setEndDate(c.to);
                  }}
                  className={cn(
                    "focus-ring flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-colors",
                    on ? "border-brand bg-brand-subtle" : "border-line bg-surface hover:border-line-strong",
                  )}
                >
                  <span className="space-y-0.5">
                    <span className="block font-semibold text-fg">{c.label}</span>
                    <span className="num block text-xs text-fg-muted">
                      {spanLabel(c.from, c.to)} · {spanDays(c.from, c.to)} days
                    </span>
                  </span>
                  {known.some((l) => l.batchId === batchId && l.date === c.from && (l.endDate ?? l.date) === c.to) && (
                    <CircleCheck className="size-4 shrink-0 text-success-fg" aria-label="Logged" />
                  )}
                </button>
              );
            })}
          </div>
          {(show("date") || show("endDate")) && (
            <p className="text-[13px] font-medium text-danger-fg">{show("date") ?? show("endDate")}</p>
          )}
          {existing && (
            <p className="text-sm text-info-fg">
              {batch?.code} is already logged for {spanLabel(date, endDate)}. You&apos;re editing that log.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <span className="text-sm font-semibold text-fg">Day</span>
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              label="Day"
              value={date === today ? "today" : date === addDays(today, -1) ? "yesterday" : "other"}
              onChange={(v) => v !== "other" && setDate(v === "today" ? today : addDays(today, -1))}
              options={[
                { value: "today", label: "Today" },
                { value: "yesterday", label: "Yesterday" },
                { value: "other", label: "Other" },
              ]}
            />
            <Input
              type="date"
              aria-label="Date"
              id="date"
              value={date}
              min={batch?.placedOn}
              max={today}
              onChange={(e) => e.target.value && setDate(e.target.value)}
              className="w-auto"
            />
          </div>
          {show("date") && <p className="text-[13px] font-medium text-danger-fg">{show("date")}</p>}
          {dayState === "loading" && !existing && (
            <p role="status" className="flex items-center gap-2 text-sm text-fg-muted">
              <LoaderCircle className="size-4 animate-spin" aria-hidden /> Checking for a log on that day…
            </p>
          )}
          {dayState === "failed" && !existing && (
            <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-warning-fg">
              We couldn&apos;t check whether that day is already logged.
              <button
                type="button"
                onClick={() => setDayAttempt((a) => a + 1)}
                className="focus-ring rounded-md font-semibold text-brand-fg"
              >
                Try again
              </button>
            </p>
          )}
          {existing && (
            <p className="text-sm text-info-fg">
              {batch?.code} is already logged for {date === today ? "today" : day(date)}. You&apos;re editing that log.
            </p>
          )}
          {covering && !existing && (
            <p className="flex flex-wrap items-center gap-x-2 text-sm text-info-fg">
              This day is in the log for {spanLabel(covering.date, covering.endDate)}.
              <button
                type="button"
                className="focus-ring rounded font-semibold text-brand-fg"
                onClick={() => {
                  setSpan(spanDays(covering.date, covering.endDate) > 8 ? "month" : "week");
                  setDate(covering.date);
                  setEndDate(covering.endDate);
                }}
              >
                Open it
              </button>
            </p>
          )}
        </div>
      )}
    </>
  );
}

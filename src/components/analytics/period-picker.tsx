"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { CalendarDays } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover } from "@/components/ui/popover";
import { Select } from "@/components/ui/select";
import { type Period, PERIOD_LABELS, PRESET_PERIODS, type PeriodRange } from "@/lib/analytics/period";
import { formatRange } from "@/lib/dates";
import { cn } from "@/lib/utils";

/**
 * The period an analytics page covers: a list of the usual ones (this or last month, the last 30
 * days, the last 3, 6 or 12 months, this or last year) and, beside it, the days it covers, which
 * open to choose any two days. It lives in the address (`?period=`, and `from` and `to` for chosen
 * days), so a view can be shared and survives a refresh. Other choices in the address are kept.
 */
export function PeriodPicker({
  period,
  options = PRESET_PERIODS,
  today,
}: {
  period: Pick<PeriodRange, "period" | "from" | "to">;
  options?: readonly Period[];
  /** The latest day that can be chosen (the farm's today); defaults to the browser's. */
  today?: string;
}) {
  const router = useRouter();
  const path = usePathname();
  const [, start] = React.useTransition();
  const [open, setOpen] = React.useState(false);
  const [from, setFrom] = React.useState(period.from);
  const [to, setTo] = React.useState(period.to);
  const [problem, setProblem] = React.useState<string | null>(null);
  const max = today ?? new Date().toISOString().slice(0, 10);
  const id = React.useId();

  const go = (set: Record<string, string | null>) => {
    const query = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(set)) {
      if (v === null) query.delete(k);
      else query.set(k, v);
    }
    start(() => router.replace(`${path}?${query}`, { scroll: false }));
  };

  const openDates = (next: boolean) => {
    if (next) {
      setFrom(period.from);
      setTo(period.to);
      setProblem(null);
    }
    setOpen(next);
  };

  const apply = () => {
    if (!from || !to) return setProblem("Choose both days.");
    if (from > to) return setProblem("The first day comes after the last.");
    if (to > max) return setProblem("That's in the future.");
    setOpen(false);
    go({ period: "custom", from, to });
  };

  const custom = period.period === "custom";
  const list = (
    <div className="w-44">
      <Select
        aria-label="Period"
        value={custom ? "custom" : period.period}
        onChange={(e) => {
          if (e.target.value === "custom") return openDates(true);
          go({ period: e.target.value, from: null, to: null });
        }}
      >
        {options.map((p) => (
          <option key={p} value={p}>
            {PERIOD_LABELS[p]}
          </option>
        ))}
        <option value="custom">{PERIOD_LABELS.custom}</option>
      </Select>
    </div>
  );
  const days = (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={open ? id : undefined}
      aria-label={`Days: ${formatRange(period)}. Choose other days`}
      onClick={() => openDates(!open)}
      className={cn(
        "focus-ring inline-flex h-11 items-center gap-2 rounded-xl border bg-surface px-3 text-sm font-semibold text-fg shadow-button transition-colors hover:border-line-strong",
        custom ? "border-brand" : "border-line",
      )}
    >
      <CalendarDays className="size-4 text-fg-subtle" aria-hidden />
      <span className="num">{formatRange(period)}</span>
    </button>
  );
  return (
    // The days open under the whole control, from its left edge: on a phone they stay on screen.
    <Popover
      open={open}
      onOpenChange={openDates}
      label="Choose the days"
      align="start"
      className="w-[min(20rem,calc(100vw-2rem))] space-y-3 p-4"
      anchor={
        <div className="flex flex-wrap items-center gap-2">
          {list}
          {days}
        </div>
      }
    >
      <form
        noValidate
        id={id}
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-sm">
            <span className="font-medium text-fg">From</span>
            <Input type="date" value={from} max={to || max} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium text-fg">To</span>
            <Input type="date" value={to} min={from} max={max} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        {problem && (
          <p role="alert" className="text-sm text-danger-fg">
            {problem}
          </p>
        )}
        <Button changes={false} type="submit" fullWidth>
          Show these days
        </Button>
      </form>
    </Popover>
  );
}

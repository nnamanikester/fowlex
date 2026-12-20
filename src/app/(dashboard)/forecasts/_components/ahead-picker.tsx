"use client";

import * as React from "react";
import { CalendarDays } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover } from "@/components/ui/popover";
import { Select } from "@/components/ui/select";
import { addMonths } from "@/lib/forecast/points";
import { AHEAD, MAX_AHEAD } from "@/lib/forecast/view";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const named = (month: string) => `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;

/**
 * How far the forecast looks: the next 3, 6 or 12 months from the list, or up to any month (two
 * years at most) beside it. A forecast looks ahead, so its period is how far, not which past days.
 */
export function AheadPicker({
  ahead,
  current,
  onChange,
}: {
  ahead: number;
  /** This month, "YYYY-MM": the forecast's first. */
  current: string;
  onChange: (ahead: number) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const last = addMonths(current, ahead - 1);
  const [until, setUntil] = React.useState(last);
  const latest = addMonths(current, MAX_AHEAD - 1);
  const preset = (AHEAD as readonly number[]).includes(ahead);
  const between = (a: string, b: string) =>
    (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5)) - Number(a.slice(5));

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setUntil(last);
        setOpen(next);
      }}
      label="Forecast up to"
      align="start"
      className="w-[min(18rem,calc(100vw-2rem))] p-4"
      anchor={
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-44">
            <Select
              aria-label="Look ahead"
              value={preset ? String(ahead) : "custom"}
              onChange={(e) => (e.target.value === "custom" ? setOpen(true) : onChange(Number(e.target.value)))}
            >
              {AHEAD.map((a) => (
                <option key={a} value={a}>
                  {`Next ${a} months`}
                </option>
              ))}
              <option value="custom">Up to a month</option>
            </Select>
          </div>
          <button
            type="button"
            aria-expanded={open}
            aria-label={`Up to ${named(last)}. Choose another month`}
            onClick={() => setOpen((o) => !o)}
            className="focus-ring inline-flex h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-semibold text-fg shadow-button hover:border-line-strong"
          >
            <CalendarDays className="size-4 text-fg-subtle" aria-hidden />
            <span className="num">
              {named(current)} – {named(last)}
            </span>
          </button>
        </div>
      }
    >
      <form
        noValidate
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!/^\d{4}-\d{2}$/.test(until)) return;
          // Never before this month, and two years ahead at most.
          const month = until < current ? current : until > latest ? latest : until;
          setOpen(false);
          onChange(between(current, month) + 1);
        }}
      >
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-fg">Up to</span>
          <Input type="month" value={until} min={current} max={latest} onChange={(e) => setUntil(e.target.value)} />
        </label>
        <Button changes={false} type="submit" fullWidth>
          Show the forecast
        </Button>
      </form>
    </Popover>
  );
}

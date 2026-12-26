"use client";

import { dayLabel } from "@/lib/shop/rules";
import type { Offer } from "@/lib/shop/service";
import { cn } from "@/lib/utils";

/** Which day: the next week's days with how many are ready, and the later ones on asking. */
export function DayPicker({
  days,
  allDays,
  onAllDays,
  date,
  birds,
  onDate,
  onBirds,
  today,
}: {
  days: Offer["days"];
  allDays: boolean;
  onAllDays: () => void;
  date: string;
  birds: number;
  onDate: (date: string) => void;
  onBirds: (birds: number) => void;
  today: string;
}) {
  return (
    <>
      <div
        role="radiogroup"
        aria-label="Day"
        id="order-date"
        className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0"
      >
        {(allDays ? days : days.slice(0, 7)).map((d) => (
          <button
            key={d.date}
            type="button"
            role="radio"
            aria-checked={date === d.date}
            onClick={() => {
              onDate(d.date);
              if (birds > d.birds) onBirds(d.birds);
            }}
            className={cn(
              "focus-ring min-w-[7.5rem] shrink-0 snap-start rounded-xl border px-4 py-3 text-left transition-colors",
              date === d.date
                ? "border-charcoal bg-charcoal text-white"
                : "border-line bg-surface text-fg hover:border-line-strong",
            )}
          >
            <span className="block text-lg font-bold">{dayLabel(d.date, today)}</span>
            <span className={cn("num block text-xs", date === d.date ? "text-white/70" : "text-fg-muted")}>
              {d.birds.toLocaleString("en-NG")} ready
            </span>
          </button>
        ))}
      </div>
      {!allDays && days.length > 7 && (
        <button
          type="button"
          onClick={onAllDays}
          className="focus-ring mt-2 rounded text-sm font-semibold text-brand-fg"
        >
          Later days
        </button>
      )}
    </>
  );
}

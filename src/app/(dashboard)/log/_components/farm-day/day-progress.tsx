"use client";

import { cn } from "@/lib/utils";

import { type Section, sectionOf, type Step } from "./plan";

/**
 * Where the day is, by its parts (Birds, Medicine, Eggs, Store, Weigh, Check), never "Step 11 of 15": a
 * count of questions jumps as answers add them and makes a short day feel long. Only the parts this
 * day has are shown; the one it's on is marked.
 */
export function DayProgress({ steps, at }: { steps: readonly Step[]; at: Step }) {
  const parts = [...new Set(steps.map(sectionOf))] as Section[];
  const here = parts.indexOf(sectionOf(at));
  return (
    <ol aria-label="The day's parts" className="flex gap-1.5 sm:gap-2">
      {parts.map((p, i) => (
        <li key={p} className="flex-auto space-y-1.5" aria-current={i === here ? "step" : undefined}>
          <span
            className={cn(
              "block whitespace-nowrap text-xs font-semibold sm:text-sm",
              i === here ? "text-fg" : i < here ? "text-fg-muted" : "text-fg-subtle",
            )}
          >
            {p}
          </span>
          <span
            aria-hidden
            className={cn(
              "block h-1.5 rounded-full transition-colors duration-300",
              i <= here ? "bg-brand" : "bg-surface-muted",
            )}
          />
        </li>
      ))}
    </ol>
  );
}

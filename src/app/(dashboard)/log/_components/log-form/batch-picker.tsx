"use client";

import { CircleCheck } from "lucide-react";

import { ageOn } from "@/lib/batches/rules";
import { cn } from "@/lib/utils";

import { type LogFormModel } from "./log-form-actions";

/** Which batch the log is for, each with its house and age, ticked once logged that day. */
export function BatchPicker({ m }: { m: LogFormModel }) {
  const { batches, batchId, setBatchId, date, loggedOn } = m;
  return (
    <>
      <fieldset className="min-w-0">
        <legend className="mb-2 text-sm font-semibold text-fg">Batch</legend>
        <div
          role="radiogroup"
          aria-label="Batch"
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:px-0"
        >
          {batches.map((b) => {
            const selected = b.id === batchId;
            return (
              <button
                key={b.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setBatchId(b.id)}
                className={cn(
                  "focus-ring flex min-w-36 shrink-0 flex-col items-start rounded-xl border px-3.5 py-2.5 text-left transition-colors",
                  selected ? "border-brand bg-brand-subtle" : "border-line bg-surface hover:border-line-strong",
                )}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="font-mono text-sm font-semibold text-fg">{b.code}</span>
                  {loggedOn(b.id) && <CircleCheck className="size-4 text-success-fg" aria-label="Logged" />}
                </span>
                <span className="text-xs text-fg-muted">
                  {b.houseName} · Day {ageOn(b, date)}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>
    </>
  );
}

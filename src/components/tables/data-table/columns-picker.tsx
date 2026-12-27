"use client";

import * as React from "react";
import { Columns3 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { type Column } from "./types";

/** Under Columns: compact rows, and which columns show (the first always does). */
export function ColumnsPicker<T>({
  label,
  choosing,
  setChoosing,
  panelId,
  compact,
  storeDensity,
  columns,
  hidden,
  toggle,
}: {
  label: string;
  choosing: boolean;
  setChoosing: React.Dispatch<React.SetStateAction<boolean>>;
  panelId: string;
  compact: boolean;
  storeDensity: (density: string) => void;
  columns: Column<T>[];
  hidden: Set<string>;
  toggle: (id: string) => void;
}) {
  return (
    <Popover
      open={choosing}
      onOpenChange={setChoosing}
      label={`Columns in ${label.toLowerCase()}`}
      className="w-60 p-2"
      anchor={
        <Button
          variant="secondary"
          size="sm"
          aria-expanded={choosing}
          aria-controls={choosing ? panelId : undefined}
          onClick={() => setChoosing((o) => !o)}
        >
          <Columns3 /> Columns
        </Button>
      }
    >
      <div id={panelId} className="p-1">
        <label className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2 text-sm text-fg hover:bg-surface-subtle">
          <input
            type="checkbox"
            checked={compact}
            onChange={() => storeDensity(compact ? "comfortable" : "compact")}
            className="size-4 accent-brand-solid"
          />
          Compact rows
        </label>
        <div aria-hidden className="mx-2 my-1 h-px bg-line" />
        <fieldset className="space-y-1">
          <legend className="px-2 pb-1 text-xs font-semibold text-fg-muted">Show columns</legend>
          {columns.map((c, i) => (
            <label
              key={c.id}
              className={cn(
                "flex min-h-9 items-center gap-2.5 rounded-lg px-2 text-sm text-fg",
                i === 0 ? "text-fg-subtle" : "cursor-pointer hover:bg-surface-subtle",
              )}
            >
              <input
                type="checkbox"
                checked={i === 0 || !hidden.has(c.id)}
                disabled={i === 0}
                onChange={() => toggle(c.id)}
                className="size-4 accent-brand-solid"
              />
              {c.header}
            </label>
          ))}
        </fieldset>
      </div>
    </Popover>
  );
}

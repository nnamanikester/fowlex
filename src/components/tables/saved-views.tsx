"use client";

import * as React from "react";
import { BookmarkPlus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover } from "@/components/ui/popover";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";

/** A view of a list: its filters, by name ("Past due", "Trials ending this week"). */
export type SavedView = { id: string; label: string; filters: Record<string, string>; count?: number };

/** Whether two sets of filters are the same, ignoring empty ones. */
export function sameFilters(a: Record<string, string>, b: Record<string, string>) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => (a[k] ?? "") === (b[k] ?? ""));
}

const readSaved = (raw: string): SavedView[] => {
  try {
    const list = JSON.parse(raw) as unknown;
    return Array.isArray(list)
      ? list.filter(
          (v): v is SavedView =>
            !!v && typeof v.id === "string" && typeof v.label === "string" && typeof v.filters === "object",
        )
      : [];
  } catch {
    return [];
  }
};

/**
 * The views above a list: the page's own (`views`, "All" first), then any this person saved in
 * this browser, as chips; the one whose filters are on is marked. "Save view" keeps the filters on
 * now under a name. Choosing one hands its filters to `onApply`, which puts them in the address.
 */
export function SavedViews({
  views,
  current,
  onApply,
  storageKey,
}: {
  views: SavedView[];
  current: Record<string, string>;
  onApply: (filters: Record<string, string>) => void;
  /** Where this list's own views are kept in the browser. */
  storageKey: string;
}) {
  const [stored, store] = useStored(`fowlex:views:${storageKey}`, "[]");
  const saved = readSaved(stored);
  const [naming, setNaming] = React.useState(false);
  const [name, setName] = React.useState("");
  const all = [...views, ...saved];
  const matches = all.some((v) => sameFilters(v.filters, current));
  const nameId = React.useId();

  const save = () => {
    const label = name.trim();
    if (!label) return;
    // One view per name: saving a name again replaces it.
    const id = `saved-${label.toLowerCase()}`;
    store(JSON.stringify([...saved.filter((v) => v.id !== id), { id, label, filters: current }]));
    setName("");
    setNaming(false);
  };
  const remove = (id: string) => store(JSON.stringify(saved.filter((v) => v.id !== id)));

  return (
    <div
      role="group"
      aria-label="Views"
      // On a phone the chips scroll sideways, fading at the edge so it's clear there are more.
      className="-mx-4 overflow-x-auto px-4 [mask-image:linear-gradient(to_right,black_88%,transparent)] md:mx-0 md:overflow-visible md:px-0 md:[mask-image:none]"
    >
      <ul className="flex min-w-max items-center gap-1.5 md:min-w-0 md:flex-wrap">
        {all.map((v) => {
          const on = sameFilters(v.filters, current);
          const mine = v.id.startsWith("saved-");
          return (
            <li
              key={v.id}
              className={cn(
                "flex h-8 items-center rounded-full border text-sm font-semibold transition-colors",
                on
                  ? "border-brand-solid bg-brand-solid text-brand-ink"
                  : "border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg",
              )}
            >
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onApply(v.filters)}
                className={cn("focus-ring inline-flex h-full items-center gap-1.5 rounded-full px-3", mine && "pr-1.5")}
              >
                {v.label}
                {v.count !== undefined && (
                  <span
                    className={cn(
                      "num rounded-full px-1.5 text-[11px] font-bold",
                      on ? "bg-white/15" : "bg-surface-muted text-fg-muted",
                    )}
                  >
                    {v.count}
                  </span>
                )}
              </button>
              {mine && (
                <button
                  type="button"
                  aria-label={`Remove the ${v.label} view`}
                  onClick={() => remove(v.id)}
                  className="focus-ring mr-1.5 grid size-5 place-items-center rounded-full opacity-70 hover:bg-black/10 hover:opacity-100"
                >
                  <X className="size-3" aria-hidden />
                </button>
              )}
            </li>
          );
        })}
        {!matches && (
          <li>
            <Popover
              open={naming}
              onOpenChange={setNaming}
              label="Save this view"
              className="w-64 p-3"
              anchor={
                <Button variant="ghost" size="sm" onClick={() => setNaming((o) => !o)} aria-expanded={naming}>
                  <BookmarkPlus /> Save view
                </Button>
              }
            >
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  save();
                }}
              >
                <label htmlFor={nameId} className="text-sm font-semibold text-fg">
                  Name this view
                </label>
                <input
                  id={nameId}
                  autoFocus
                  value={name}
                  maxLength={40}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Lagos trials"
                  className="min-h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-[16px] text-fg outline-none focus:border-brand focus:ring-4 focus:ring-brand/15 sm:text-sm"
                />
                <p className="text-xs text-fg-subtle">Kept in this browser, for you.</p>
                <Button changes={false} type="submit" size="sm" fullWidth disabled={!name.trim()}>
                  Save view
                </Button>
              </form>
            </Popover>
          </li>
        )}
      </ul>
    </div>
  );
}

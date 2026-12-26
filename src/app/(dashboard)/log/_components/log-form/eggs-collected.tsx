"use client";

import * as React from "react";

import { Field } from "@/components/auth";
import { Input } from "@/components/ui/input";
import { EGG_SIZE_LABELS, EGG_SIZES, type Eggs, TRAY, trays } from "@/lib/logs/rules";

/**
 * A layer flock's eggs, counted the way they're packed: full trays of 30 and loose eggs, then the
 * cracked ones, and (if they were graded) the good ones by size.
 */
export function EggsCollected({
  eggs,
  onChange,
  error,
  over = "",
}: {
  eggs: Eggs | null;
  onChange: (eggs: Eggs | null) => void;
  error?: string;
  over?: string;
}) {
  const collected = eggs?.collected ?? 0;
  const [graded, setGraded] = React.useState(!!eggs?.sizes);
  const change = (next: Partial<Eggs>) => {
    const merged: Eggs = { collected, cracked: eggs?.cracked ?? 0, sizes: eggs?.sizes ?? null, ...next };
    onChange(merged.collected || merged.cracked || merged.sizes ? merged : null);
  };
  const whole = (v: string) => (v === "" ? 0 : Math.max(0, Math.floor(Number(v)) || 0));
  const full = Math.floor(collected / TRAY);
  const loose = collected % TRAY;
  const good = collected - (eggs?.cracked ?? 0);
  return (
    <section className="space-y-3" aria-labelledby="eggs-title">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="eggs-title" className="text-sm font-semibold text-fg">
          Eggs collected{over}
        </h2>
        {collected > 0 && (
          <p className="num text-xs text-fg-muted" aria-live="polite">
            {collected.toLocaleString("en-NG")} eggs · {good.toLocaleString("en-NG")} good
          </p>
        )}
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field id="eggTrays" label="Trays" hint={`${TRAY} eggs a tray`}>
          {(a11y) => (
            <Input
              {...a11y}
              inputMode="numeric"
              className="num h-14 text-xl"
              placeholder="0"
              value={full ? String(full) : ""}
              onChange={(e) => change({ collected: whole(e.target.value) * TRAY + loose })}
            />
          )}
        </Field>
        <Field id="eggLoose" label="Loose eggs">
          {(a11y) => (
            <Input
              {...a11y}
              inputMode="numeric"
              className="num h-14 text-xl"
              placeholder="0"
              value={loose ? String(loose) : ""}
              onChange={(e) => change({ collected: full * TRAY + whole(e.target.value) })}
            />
          )}
        </Field>
        <Field id="eggCracked" label="Cracked" hint="Of those collected">
          {(a11y) => (
            <Input
              {...a11y}
              inputMode="numeric"
              className="num h-14 text-xl"
              placeholder="0"
              value={eggs?.cracked ? String(eggs.cracked) : ""}
              onChange={(e) => change({ cracked: whole(e.target.value) })}
            />
          )}
        </Field>
      </div>
      {collected > 0 && <p className="text-xs text-fg-muted">{trays(collected)} in all.</p>}
      <label className="flex items-center gap-2 text-sm text-fg">
        <input
          type="checkbox"
          className="size-4 accent-[rgb(var(--brand-solid))]"
          checked={graded}
          onChange={(e) => {
            setGraded(e.target.checked);
            if (!e.target.checked) change({ sizes: null });
          }}
        />
        Graded by size
      </label>
      {graded && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {EGG_SIZES.map((k) => (
            <Field key={k} id={`egg-${k}`} label={EGG_SIZE_LABELS[k]}>
              {(a11y) => (
                <Input
                  {...a11y}
                  inputMode="numeric"
                  className="num"
                  placeholder="0"
                  value={eggs?.sizes?.[k] ? String(eggs.sizes[k]) : ""}
                  onChange={(e) =>
                    change({
                      sizes: {
                        ...(Object.fromEntries(EGG_SIZES.map((s) => [s, 0])) as Record<
                          (typeof EGG_SIZES)[number],
                          number
                        >),
                        ...eggs?.sizes,
                        [k]: whole(e.target.value),
                      },
                    })
                  }
                />
              )}
            </Field>
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="text-[13px] font-medium text-danger-fg">
          {error}
        </p>
      )}
    </section>
  );
}

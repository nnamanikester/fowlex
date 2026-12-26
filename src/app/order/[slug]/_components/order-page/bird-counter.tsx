"use client";

import * as React from "react";
import { Minus, Plus } from "lucide-react";

import { Chip } from "./chip";
import { QUICK } from "./helpers";
import { RoundButton } from "./round-button";

/** How many birds: fewer and more, the number to type, and the quick amounts. */
export function BirdCounter({
  birds,
  max,
  invalid,
  onBirds,
}: {
  birds: number;
  max: number;
  invalid: boolean;
  onBirds: React.Dispatch<React.SetStateAction<number>>;
}) {
  return (
    <>
      <div className="flex items-center gap-3">
        <RoundButton
          label="One bird fewer"
          disabled={birds <= 1}
          onClick={() => onBirds((b) => Math.max(1, b - (b > 20 ? 5 : 1)))}
        >
          <Minus />
        </RoundButton>
        <label className="block min-w-0 flex-1 text-center">
          <span className="sr-only">Number of birds</span>
          <input
            id="order-birds"
            size={1}
            inputMode="numeric"
            aria-invalid={invalid ? true : undefined}
            aria-describedby="order-birds-note"
            value={birds ? String(birds) : ""}
            placeholder="0"
            onChange={(e) => onBirds(Number(e.target.value.replace(/\D/g, "").slice(0, 6)) || 0)}
            className="num w-full bg-transparent text-center text-4xl font-extrabold tracking-tight text-fg-heading outline-none placeholder:text-fg-subtle focus-visible:underline focus-visible:decoration-comb focus-visible:decoration-4 focus-visible:underline-offset-8 sm:text-7xl"
          />
        </label>
        <RoundButton
          label="One bird more"
          disabled={birds >= max}
          onClick={() => onBirds((b) => Math.min(max, b + (b >= 20 ? 5 : 1)))}
        >
          <Plus />
        </RoundButton>
      </div>
      <div role="group" aria-label="Quick amounts" className="mt-4 flex flex-wrap justify-center gap-2">
        {QUICK.filter((q) => q <= max).map((q) => (
          <Chip key={q} pressed={birds === q} onClick={() => onBirds(q)}>
            {q}
          </Chip>
        ))}
        {max > 0 && !QUICK.includes(max) && max < 2000 && (
          <Chip pressed={birds === max} onClick={() => onBirds(max)}>
            All {max.toLocaleString("en-NG")}
          </Chip>
        )}
      </div>
    </>
  );
}

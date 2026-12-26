"use client";

import { Stagger } from "@/components/onboarding/motion";
import { Choice } from "@/components/simple-flow";
import { FARM_BAND_LABELS, FARM_BANDS } from "@/lib/onboarding/rules";

import type { Signup } from "./use-signup";

/** How many farms they run: one choice. */
export function FarmChoices({ s }: { s: Signup }) {
  const { farms, setFarms, setErrors } = s;
  return (
    <Stagger className="space-y-3" role="radiogroup" aria-label="How many farms">
      {FARM_BANDS.map((b) => (
        <Choice
          key={b}
          mark="radio"
          selected={farms === b}
          onSelect={() => {
            setErrors({});
            setFarms(b);
          }}
          title={FARM_BAND_LABELS[b]}
        />
      ))}
    </Stagger>
  );
}

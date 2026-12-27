"use client";

import * as React from "react";
import { MapPin } from "lucide-react";
import { Field } from "@/components/auth";
import { bigInput } from "@/components/onboarding/flow";
import { Select } from "@/components/ui/select";

import { type Setup } from "./use-setup";

/** Setup's "farm-state" screen: what it asks. */
export function FarmStateStep({ s }: { s: Setup }) {
  const { view, state, setState, setErrors, err } = s;
  return (
    <>
      <Field id="state" label="State" error={err("state")}>
        {(a11y) => (
          <Select
            {...a11y}
            value={state}
            placeholder="Choose the state"
            onChange={(e) => {
              setState(e.target.value);
              setErrors({});
            }}
            className={bigInput}
          >
            {view.states.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {/* The pin drops onto the state they chose, gently: their farm has a place. */}
      <div aria-hidden className="mt-6 flex min-h-16 items-center gap-3">
        {state && (
          <>
            <span
              key={state}
              className="ob-drop grid size-12 place-items-center rounded-full bg-comb-subtle text-comb dark:bg-comb/15"
            >
              <MapPin className="size-6" strokeWidth={1.8} />
            </span>
            <span key={`${state}-name`} className="ob-item text-lg font-semibold text-fg-heading">
              {state}
            </span>
          </>
        )}
      </div>
    </>
  );
}

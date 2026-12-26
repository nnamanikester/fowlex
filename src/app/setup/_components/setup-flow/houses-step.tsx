"use client";

import * as React from "react";
import { Field } from "@/components/auth";
import { bigInput } from "@/components/onboarding/flow";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import { type Setup } from "./use-setup";

/** Setup's "houses" screen: what it asks. */
export function HousesStep({ s }: { s: Setup }) {
  const { houses, setHouses, err } = s;
  return (
    <>
      <ol className="space-y-3">
        {houses.map((h, i) => (
          <li key={h.id ?? i} className="space-y-3 rounded-2xl border border-line p-4">
            <Field id={`house-${i}`} label={`House ${i + 1}: name`} error={err(`houses.${i}.name`)}>
              {(a11y) => (
                <Input
                  {...a11y}
                  value={h.name}
                  onChange={(e) =>
                    setHouses((rows) => rows.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))
                  }
                  maxLength={40}
                  className={bigInput}
                />
              )}
            </Field>
            <Field id={`capacity-${i}`} label="Birds it holds" error={err(`houses.${i}.capacity`)}>
              {(a11y) => (
                <Input
                  {...a11y}
                  value={h.capacity ? h.capacity.toLocaleString("en-NG") : ""}
                  onChange={(e) => {
                    const n = Number(e.target.value.replace(/\D/g, "").slice(0, 7));
                    setHouses((rows) => rows.map((r, j) => (j === i ? { ...r, capacity: n } : r)));
                  }}
                  inputMode="numeric"
                  className={cn(bigInput, "num")}
                />
              )}
            </Field>
          </li>
        ))}
      </ol>
    </>
  );
}

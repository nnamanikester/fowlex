"use client";

import { Question } from "@/components/flow";
import { Field } from "@/components/auth";
import { Input } from "@/components/ui/input";
import { type HealthKind } from "@/lib/health/rules";

export function NameStep({
  kind,
  name,
  setName,
  invalid,
}: {
  kind: HealthKind | null;
  name: string;
  setName: (v: string) => void;
  invalid: boolean;
}) {
  return (
    <Question
      title={kind === "vaccination" ? "What's the vaccine called?" : "What's the medicine called?"}
      hint="As it's written on the pack."
    >
      <Field id="health-name" label="Name">
        {(a11y) => (
          <Input
            {...a11y}
            autoFocus
            maxLength={120}
            value={name}
            aria-invalid={invalid || undefined}
            placeholder={kind === "vaccination" ? "Fowl pox" : "Amprolium"}
            onChange={(e) => setName(e.target.value)}
            className="h-14 text-lg sm:text-lg"
          />
        )}
      </Field>
    </Question>
  );
}

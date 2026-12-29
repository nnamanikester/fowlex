"use client";

import { Question } from "@/components/flow";
import { Button } from "@/components/ui/button";
import { DecimalInput } from "@/components/ui/decimal-input";

import { type DayBatch, weekOf } from "./plan";
import { type FarmDayModel } from "./use-farm-day";

/** A broiler batch's weigh day (each week): "Weigh a few birds from B-04?", their average, or Skip. */
export function WeighStep({ m, batch }: { m: FarmDayModel; batch: DayBatch }) {
  const kg = m.answers.weights[batch.id] ?? null;
  return (
    <Question
      title={`Weigh a few birds from ${batch.code}?`}
      hint={`Week ${weekOf(batch, m.date)}: weigh five or ten, and type their average.`}
    >
      <div className="space-y-4">
        <label className="block space-y-2">
          <span className="block text-base font-semibold text-fg">Average weight, in kg</span>
          <DecimalInput
            value={kg}
            onValueChange={(v) => m.setWeight(batch.id, v)}
            decimals={3}
            inputMode="decimal"
            placeholder="1.2"
            aria-invalid={(m.tried && !!m.problem) || undefined}
            className="h-14 text-2xl font-semibold"
          />
        </label>
        <Button variant="secondary" size="lg" fullWidth changes={false} onClick={() => m.skipWeight(batch.id)}>
          Skip
        </Button>
      </div>
    </Question>
  );
}

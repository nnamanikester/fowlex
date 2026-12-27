"use client";

import { AmountStep, Question } from "@/components/flow";
import { type HealthKind } from "@/lib/health/rules";

export function CostStep({
  kind,
  name,
  batchCode,
  costKobo,
  setCostKobo,
}: {
  kind: HealthKind | null;
  name: string;
  batchCode: string;
  costKobo: number | null;
  setCostKobo: (v: number | null) => void;
}) {
  return (
    <Question
      title={kind === "vet-visit" ? "What did the vet charge?" : `What did ${name.trim() || "it"} cost?`}
      hint={`Leave it empty if nothing was paid. It goes under Expenses for ${batchCode}, so you don't enter it twice.`}
    >
      <AmountStep id="health-cost" label="Cost in all" value={costKobo} onChange={setCostKobo} />
    </Question>
  );
}

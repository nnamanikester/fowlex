"use client";

import { PickStep, Question } from "@/components/flow";
import { NOT_IN_STORE } from "@/lib/health/flow";
import { type HealthKind } from "@/lib/health/rules";
import { quantity as amountOf, type Unit } from "@/lib/inventory/rules";

import { type StockChoice } from "./helpers";

export function ItemStep({
  kind,
  itemId,
  choices,
  onPick,
}: {
  kind: HealthKind | null;
  itemId: string | null;
  choices: StockChoice[];
  onPick: (id: string) => void;
}) {
  return (
    <Question
      title={kind === "vaccination" ? "Which vaccine?" : "Which medicine?"}
      hint="From your store, so it comes off what's left."
    >
      <PickStep
        label={kind === "vaccination" ? "Search vaccines" : "Search medicines"}
        value={itemId}
        options={[
          ...choices.map((s) => ({
            id: s.id,
            title: s.name,
            detail: `${s.about ? "about " : ""}${amountOf(Math.max(0, s.onHand), s.unit as Unit)} left`,
          })),
          { id: NOT_IN_STORE, title: "Not in the store", detail: "Type its name" },
        ]}
        onPick={onPick}
      />
    </Question>
  );
}

"use client";

import { CountStep, Question } from "@/components/flow";
import { quantity as amountOf, type Unit } from "@/lib/inventory/rules";

export function AmountGivenStep({
  item,
  count,
  setCount,
  invalid,
}: {
  item: { name: string; unit: string; onHand: number; about?: boolean };
  count: number;
  setCount: (v: number) => void;
  invalid: boolean;
}) {
  return (
    <Question
      title={`How much ${item.name} was given?`}
      hint={`${item.about ? "About " : ""}${amountOf(Math.max(0, item.onHand), item.unit as Unit)} left in the store.`}
    >
      <CountStep
        id="health-count"
        label={item.name}
        unit={item.unit}
        value={count}
        onChange={setCount}
        invalid={invalid}
      />
    </Question>
  );
}
